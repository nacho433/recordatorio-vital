// Reporte de adherencia a partir de los conteos diarios de reminders.
// adherencia = tomadas / (tomadas + sin confirmar). Las pendientes (tomas de
// hoy que todavía pueden confirmarse) no cuentan en el porcentaje.
// Es un recuento de hechos: no interpreta clínicamente (regla 7.1).

const porcentaje = (confirmadas, omitidas) => {
  const resueltas = confirmadas + omitidas;
  return resueltas ? Math.round((confirmadas * 100) / resueltas) : null;
};

// Campos que se suman para el total del período (incluye el canal: voz o toque)
const CAMPOS = ['confirmadas', 'confirmadas_por_voz', 'confirmadas_por_toque', 'omitidas', 'pendientes'];

function calcularReporte({ zona_horaria, desde, hasta, dias }) {
  const total = Object.fromEntries(CAMPOS.map((c) => [c, dias.reduce((acc, d) => acc + (d[c] ?? 0), 0)]));
  return {
    zona_horaria,
    desde,
    hasta,
    dias: dias.map((d) => ({ ...d, porcentaje: porcentaje(d.confirmadas, d.omitidas) })),
    total: { ...total, porcentaje: porcentaje(total.confirmadas, total.omitidas) },
    dias_con_tomas_sin_confirmar: dias.filter((d) => d.omitidas > 0).length,
  };
}

module.exports = { calcularReporte, porcentaje };
