// Resumen del día a partir de las filas del feed (mismo formato que feed_cache).
// Cuenta solo tomas de medicación; las citas se informan aparte.
// Es un recuento de hechos: no interpreta clínicamente (regla 7.1).
export function resumenDelDia(filas, ahora = new Date()) {
  const tomas = filas.filter((f) => f.tipo_origen === 'medicacion');
  const contar = (estados) => tomas.filter((f) => estados.includes(f.estado)).length;
  const proxima = tomas
    .filter((f) => ['pendiente', 'notificado'].includes(f.estado) && new Date(f.programado_para) > ahora)
    .sort((a, b) => a.programado_para.localeCompare(b.programado_para))[0] ?? null;
  return {
    total: tomas.length,
    confirmadas: contar(['confirmado']),
    pendientes: contar(['pendiente', 'notificado']),
    omitidas: contar(['omitido']),
    proxima,
    avisosDeCita: filas.filter((f) => f.tipo_origen === 'cita').length,
  };
}
