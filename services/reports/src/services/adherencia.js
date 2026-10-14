// Reporte de adherencia a partir de los conteos diarios de reminders.
// adherencia = tomadas / (tomadas + sin confirmar). Las pendientes (tomas de
// hoy que todavía pueden confirmarse) no cuentan en el porcentaje.
// Es un recuento de hechos: no interpreta clínicamente (regla 7.1).

const porcentaje = (confirmadas, omitidas) => {
  const resueltas = confirmadas + omitidas;
  return resueltas ? Math.round((confirmadas * 100) / resueltas) : null;
};

function calcularReporte({ zona_horaria, desde, hasta, dias }) {
  const total = dias.reduce(
    (acc, d) => ({
      confirmadas: acc.confirmadas + d.confirmadas,
      omitidas: acc.omitidas + d.omitidas,
      pendientes: acc.pendientes + d.pendientes,
    }),
    { confirmadas: 0, omitidas: 0, pendientes: 0 },
  );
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
