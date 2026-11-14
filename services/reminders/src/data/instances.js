// Acceso a datos: reminders.reminder_instances (serie temporal particionada)
const { getPool } = require('@rv/shared');

const COLUMNS = `id, user_id, tipo_origen, origen_id, programado_para, estado, confirmado_en, canal_confirmacion, created_at`;

// Inserta en bloque; las ya existentes se ignoran gracias al índice único
async function insertMany(rows) {
  if (!rows.length) return 0;
  const { rowCount } = await getPool().query(
    `INSERT INTO reminders.reminder_instances (user_id, tipo_origen, origen_id, programado_para)
     SELECT * FROM unnest($1::uuid[], $2::varchar[], $3::uuid[], $4::timestamptz[])
     ON CONFLICT (tipo_origen, origen_id, programado_para) DO NOTHING`,
    [rows.map((r) => r.user_id), rows.map((r) => r.tipo_origen), rows.map((r) => r.origen_id), rows.map((r) => r.programado_para)],
  );
  return rowCount;
}

// Al cambiar o desactivar un origen, sus instancias futuras sin resolver se descartan
async function deleteFuturePending(tipo_origen, origen_id, now) {
  await getPool().query(
    `DELETE FROM reminders.reminder_instances
      WHERE tipo_origen = $1 AND origen_id = $2 AND estado = 'pendiente' AND programado_para > $3`,
    [tipo_origen, origen_id, now],
  );
}

// Feed unificado: tomas y citas con los datos necesarios para mostrarlas
// y para programar la notificación local en el dispositivo
async function feed(userId, from, to) {
  const { rows } = await getPool().query(
    `SELECT ri.id, ri.tipo_origen, ri.origen_id, ri.programado_para, ri.estado,
            ri.confirmado_en, ri.canal_confirmacion,
            CASE ri.tipo_origen
              WHEN 'medicacion' THEN
                json_build_object('nombre', m.nombre, 'dosis', m.dosis, 'instrucciones', m.instrucciones)
              WHEN 'cita' THEN
                json_build_object('titulo', a.titulo, 'categoria', a.categoria, 'lugar', a.lugar,
                                  'profesional_especialidad', a.profesional_especialidad, 'fecha_hora', a.fecha_hora)
              -- Control de presión (6R.6a): solo la configuración, sin valores de salud
              WHEN 'medicion_presion' THEN
                json_build_object('hora', to_char(cp.hora, 'HH24:MI'), 'frecuencia_tipo', cp.frecuencia_tipo,
                                  'cada_n_dias', cp.cada_n_dias, 'dias_semana', cp.dias_semana)
            END AS detalle
       FROM reminders.reminder_instances ri
       LEFT JOIN reminders.medications m ON ri.tipo_origen = 'medicacion' AND m.id = ri.origen_id
       LEFT JOIN reminders.appointments a ON ri.tipo_origen = 'cita' AND a.id = ri.origen_id
       LEFT JOIN reminders.controles_presion cp ON ri.tipo_origen = 'medicion_presion' AND cp.id = ri.origen_id
      WHERE ri.user_id = $1 AND ri.programado_para >= $2 AND ri.programado_para <= $3
      ORDER BY ri.programado_para`,
    [userId, from, to],
  );
  return rows;
}

async function findForUpdate(client, userId, id) {
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM reminders.reminder_instances WHERE id = $1 AND user_id = $2 FOR UPDATE`,
    [id, userId],
  );
  return rows[0];
}

async function markConfirmed(client, id, { confirmado_en, canal }) {
  const { rows } = await client.query(
    `UPDATE reminders.reminder_instances
        SET estado = 'confirmado', confirmado_en = $2, canal_confirmacion = $3
      WHERE id = $1 RETURNING ${COLUMNS}`,
    [id, confirmado_en, canal],
  );
  return rows[0];
}

// Tomas vencidas sin confirmar → omitido. lookbackDays acota la búsqueda a
// particiones recientes.
async function markOmitted(now, omissionMinutes, lookbackDays = 7) {
  const { rows } = await getPool().query(
    `UPDATE reminders.reminder_instances
        SET estado = 'omitido'
      WHERE tipo_origen = 'medicacion' AND estado IN ('pendiente', 'notificado')
        AND programado_para <= $1::timestamptz - make_interval(mins => $2)
        AND programado_para > $1::timestamptz - make_interval(days => $3)
      RETURNING ${COLUMNS}`,
    [now, omissionMinutes, lookbackDays],
  );
  return rows;
}

// Controles de presión cuya ventana se cerró sin medición → omitido (6R.6a, A2).
// SILENCIOSO: el job no publica nada (no es una toma: no hay toma_omitida, no
// avisa al acompañante, D8, y prediction no se entera). Solo el panel muestra
// "No se midió". Una lectura tardía con medido_en en la ventana igual lo cumple.
async function markMedicionesVencidas(now, ventanaDespuesMin, lookbackDays = 7) {
  const { rowCount } = await getPool().query(
    `UPDATE reminders.reminder_instances
        SET estado = 'omitido'
      WHERE tipo_origen = 'medicion_presion' AND estado IN ('pendiente', 'notificado')
        AND programado_para <= $1::timestamptz - make_interval(mins => $2)
        AND programado_para > $1::timestamptz - make_interval(days => $3)`,
    [now, ventanaDespuesMin, lookbackDays],
  );
  return rowCount;
}

// Avisos de cita cuyo momento llegó → notificado, con los datos de la cita
async function takeDueAppointmentNotices(now, lookbackDays = 7) {
  const { rows } = await getPool().query(
    `UPDATE reminders.reminder_instances ri
        SET estado = 'notificado'
       FROM reminders.appointments a
      WHERE ri.tipo_origen = 'cita' AND a.id = ri.origen_id AND ri.estado = 'pendiente'
        AND ri.programado_para <= $1
        AND ri.programado_para > $1::timestamptz - make_interval(days => $2)
      RETURNING ri.id, ri.user_id, ri.origen_id, ri.programado_para,
                a.titulo, a.lugar, a.categoria, a.fecha_hora, a.estado AS estado_cita`,
    [now, lookbackDays],
  );
  return rows;
}

// Conteo de tomas por día local (zona IANA del usuario) para reportes de
// adherencia. Solo tomas cuya hora ya pasó: las futuras todavía no cuentan.
async function conteoPorDia(userId, zona, desde, hasta, ahora) {
  const { rows } = await getPool().query(
    `SELECT to_char((programado_para AT TIME ZONE $2)::date, 'YYYY-MM-DD') AS fecha,
            count(*) FILTER (WHERE estado = 'confirmado')::int AS confirmadas,
            -- canal de confirmación (columna de la Fase 1; sin migración)
            count(*) FILTER (WHERE estado = 'confirmado' AND canal_confirmacion = 'voz')::int AS confirmadas_por_voz,
            count(*) FILTER (WHERE estado = 'confirmado' AND canal_confirmacion = 'toque')::int AS confirmadas_por_toque,
            count(*) FILTER (WHERE estado = 'omitido')::int AS omitidas,
            count(*) FILTER (WHERE estado IN ('pendiente', 'notificado'))::int AS pendientes
       FROM reminders.reminder_instances
      WHERE user_id = $1 AND tipo_origen = 'medicacion'
        AND programado_para >= $3 AND programado_para < $4 AND programado_para <= $5
      GROUP BY 1 ORDER BY 1`,
    [userId, zona, desde, hasta, ahora],
  );
  return rows;
}

// Fase 7.4 (servicio prediction, REST interno): tomas de medicación ya
// resueltas de una persona, para calcular sus variables de adherencia
async function tomasResueltas(userId, desde, hasta) {
  const { rows } = await getPool().query(
    `SELECT programado_para, estado, confirmado_en
       FROM reminders.reminder_instances
      WHERE user_id = $1 AND tipo_origen = 'medicacion' AND estado IN ('confirmado', 'omitido')
        AND programado_para >= $2 AND programado_para < $3
      ORDER BY programado_para`,
    [userId, desde, hasta],
  );
  return rows;
}

// Tomas de medicación todavía sin resolver que vencen en la ventana, de todas
// las personas, con el nombre del remedio (para el aviso amable)
async function tomasProximas(desde, hasta) {
  const { rows } = await getPool().query(
    `SELECT i.id AS instance_id, i.user_id, i.programado_para, m.nombre AS medicamento
       FROM reminders.reminder_instances i
       JOIN reminders.medications m ON m.id = i.origen_id
      WHERE i.tipo_origen = 'medicacion' AND i.estado IN ('pendiente', 'notificado')
        AND i.programado_para >= $1 AND i.programado_para < $2
      ORDER BY i.programado_para`,
    [desde, hasta],
  );
  return rows;
}

module.exports = {
  conteoPorDia, tomasResueltas, tomasProximas,
  insertMany, deleteFuturePending, feed, findForUpdate, markConfirmed, markOmitted, markMedicionesVencidas,
  takeDueAppointmentNotices,
};
