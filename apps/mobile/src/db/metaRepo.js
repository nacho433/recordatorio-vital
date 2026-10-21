// sync_meta: estado de la sincronización (solo local)
export const CLAVES = {
  ULTIMA_SYNC_OK: 'ultima_sync_ok',
  ULTIMA_BAJADA_FEED: 'ultima_bajada_feed',
  PERMISO_ALARMA_PEDIDO: 'permiso_alarma_exacta_pedido',
  // Fase 6.3: acompañantes activos con teléfono (JSON [{nombre, telefono}]),
  // para poder llamarlos sin datos, y si ya se explicó el botón de ayuda
  ACOMPANANTES: 'acompanantes',
  AYUDA_EXPLICADA: 'ayuda_explicada',
  // Fase 6.3b: instante de la última lectura completa de Health Connect, y si
  // la persona eligió "Ahora no" al ofrecerle conectar la presión del reloj
  HC_ULTIMA_LECTURA: 'hc_ultima_lectura',
  PRESION_POSPUESTA: 'presion_pospuesta',
  // Fase 8.1: nivel de accesibilidad local (JSON; ver src/accesibilidad/perfilLocal.js)
  PERFIL_ACCESIBILIDAD: 'perfil_accesibilidad',
  // Fase 8.2a: telemetría local del motor (7 días) y estado de las sugerencias
  TELEMETRIA_ACCESIBILIDAD: 'telemetria_accesibilidad',
  SUGERENCIA_SILENCIADA_HASTA: 'sugerencia_silenciada_hasta',
  R1_EVALUADA: 'accesibilidad_r1_evaluada',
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
