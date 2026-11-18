// sync_meta: estado de la sincronización (solo local)
export const CLAVES = {
  ULTIMA_SYNC_OK: 'ultima_sync_ok',
  ULTIMA_BAJADA_FEED: 'ultima_bajada_feed',
  PERMISO_ALARMA_PEDIDO: 'permiso_alarma_exacta_pedido',
  // Fase 6.3: acompañantes activos con teléfono (JSON [{nombre, telefono}]),
  // para poder llamarlos sin datos, y si ya se explicó el botón de ayuda
  ACOMPANANTES: 'acompanantes',
  AYUDA_EXPLICADA: 'ayuda_explicada',
  // Fase 8.1: nivel de accesibilidad local (JSON; ver src/accesibilidad/perfilLocal.js)
  PERFIL_ACCESIBILIDAD: 'perfil_accesibilidad',
  // Fase 8.2a: telemetría local del motor (7 días) y estado de las sugerencias
  TELEMETRIA_ACCESIBILIDAD: 'telemetria_accesibilidad',
  SUGERENCIA_SILENCIADA_HASTA: 'sugerencia_silenciada_hasta',
  R1_EVALUADA: 'accesibilidad_r1_evaluada',
  // Fase 6R.5b: presión automática desde Samsung Health. La marca de la última
  // lectura y los uid ya encolados de la ventana de 7 días (JSON {uid: medido_en},
  // sin valores de salud), para no reenviar lo que el servidor ya tiene.
  SAMSUNG_MARCA: 'samsung_ultima_lectura',
  SAMSUNG_VISTOS: 'samsung_uids_vistos',
  // Fase 6R.6b: referencia de brazalete de la persona (JSON {sistolica, diastolica}:
  // medianas de 30 días que calcula health). Solo ese valor, para verificar sin
  // red la calidad de una lectura del reloj (verificarLecturaReloj, criterio a).
  REFERENCIA_BRAZALETE: 'referencia_brazalete',
  // Fase 6U.4a: diario de diagnóstico de las respuestas a pedidos de ubicación
  // (JSON, últimas 50, SIN coordenadas; ver src/ubicacion/diario.js)
  DIARIO_UBICACION: 'diario_ubicacion',
  // Fase 6U.4b (U10): '1' si algún acompañante activo tiene el permiso de
  // ubicación (del último sync) y cuándo se envió la última del sync
  UBICACION_COMPARTIDA: 'ubicacion_compartida',
  ULTIMA_UBICACION_SYNC: 'ultima_ubicacion_sync',
};

export async function leer(db, clave) {
  const row = await db.getFirstAsync('SELECT valor FROM sync_meta WHERE clave = ?', [clave]);
  return row ? row.valor : null;
}

export async function escribir(db, clave, valor) {
  await db.runAsync(
    'INSERT INTO sync_meta (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor',
    [clave, valor],
  );
}

export async function vaciar(db) {
  await db.runAsync('DELETE FROM sync_meta');
}
