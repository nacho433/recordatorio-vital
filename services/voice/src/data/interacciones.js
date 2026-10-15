// Acceso a datos: voice.voice_interactions (solo metadatos)
const { getPool } = require('@rv/shared');

const COLUMNS = 'id, user_id, intencion, exito, intentos, duracion_ms, reconocido_en';

async function insertar(userId, i) {
  const { rows } = await getPool().query(
    `INSERT INTO voice.voice_interactions (user_id, intencion, exito, intentos, duracion_ms, reconocido_en)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLUMNS}`,
    [userId, i.intencion, i.exito, i.intentos, i.duracion_ms ?? null, i.reconocido_en],
  );
  return rows[0];
}

// Agregados de un usuario desde una fecha (los porcentajes se calculan en el servicio)
async function agregados(userId, desde) {
  const { rows } = await getPool().query(
    `SELECT count(*)::int AS interacciones,
            count(*) FILTER (WHERE intencion <> 'no_entendido')::int AS reconocidas,
            count(*) FILTER (WHERE exito)::int AS exitosas,
            count(*) FILTER (WHERE intencion = 'negar')::int AS negadas,
            coalesce(avg(intentos), 0)::float AS intentos_promedio,
            coalesce(avg(duracion_ms), 0)::float AS duracion_promedio_ms
       FROM voice.voice_interactions
      WHERE user_id = $1 AND reconocido_en >= $2`,
    [userId, desde],
  );
  return rows[0];
}

module.exports = { insertar, agregados };
