// sync_meta: estado de la sincronización (solo local)
export const CLAVES = {
  ULTIMA_SYNC_OK: 'ultima_sync_ok',
  ULTIMA_BAJADA_FEED: 'ultima_bajada_feed',
  PERMISO_ALARMA_PEDIDO: 'permiso_alarma_exacta_pedido',
  // Fase 6.3: acompañantes activos con teléfono (JSON [{nombre, telefono}]),
  // para poder llamarlos sin datos, y si ya se explicó el botón de ayuda
  ACOMPANANTES: 'acompanantes',
  AYUDA_EXPLICADA: 'ayuda_explicada',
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
