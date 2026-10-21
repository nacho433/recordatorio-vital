// estudio_sesiones / estudio_eventos (migración local v4, Fase 8.2b):
// instrumentación del piloto, anónima. Solo el código de participante; nunca
// nombre ni user_id. No se borran al cerrar sesión (metaRepo.vaciar no las toca).

export async function abrirSesion(db, { codigo, fase, ahora }) {
  const t = ahora.toISOString();
  const r = await db.runAsync(
    'INSERT INTO estudio_sesiones (codigo_participante, fase, iniciada_en, creado_en) VALUES (?, ?, ?, ?)',
    [codigo, fase, t, t],
  );
  return r.lastInsertRowId;
}

export function sesionAbierta(db) {
  return db.getFirstAsync('SELECT * FROM estudio_sesiones WHERE cerrada_en IS NULL ORDER BY id DESC LIMIT 1');
}

export async function cerrarSesion(db, id, ahora) {
  await db.runAsync('UPDATE estudio_sesiones SET cerrada_en = ? WHERE id = ? AND cerrada_en IS NULL', [ahora.toISOString(), id]);
}

export async function registrarEvento(db, sesionId, e) {
  await db.runAsync(
    `INSERT INTO estudio_eventos
       (sesion_id, tipo_evento, tarea, inicio, fin, duracion_ms, exito, nivel_accesibilidad, creado_en)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [sesionId, e.tipo_evento, e.tarea ?? null, e.inicio ?? null, e.fin ?? null, e.duracion_ms ?? null,
      e.exito ?? null, e.nivel_accesibilidad, e.creado_en],
  );
}

export function sesiones(db) {
  return db.getAllAsync('SELECT * FROM estudio_sesiones ORDER BY id');
}

export function eventosDe(db, sesionId) {
  return db.getAllAsync('SELECT * FROM estudio_eventos WHERE sesion_id = ? ORDER BY id', [sesionId]);
}

// Sesiones cerradas que todavía no se exportaron, con sus eventos
export async function paraExportar(db) {
  const lista = await db.getAllAsync('SELECT * FROM estudio_sesiones WHERE cerrada_en IS NOT NULL AND exportada_en IS NULL ORDER BY id');
  return Promise.all(lista.map(async (s) => ({ sesion: s, eventos: await eventosDe(db, s.id) })));
}

export async function marcarExportadas(db, ids, ahora) {
  for (const id of ids) {
    await db.runAsync('UPDATE estudio_sesiones SET exportada_en = ? WHERE id = ?', [ahora.toISOString(), id]);
  }
}

// Borra lo ya exportado (los eventos caen por ON DELETE CASCADE)
export async function borrarExportadas(db) {
  const r = await db.runAsync('DELETE FROM estudio_sesiones WHERE exportada_en IS NOT NULL');
  return r.changes;
}
