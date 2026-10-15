// Conteos diarios de tomas para los reportes (los consume el servicio reports).
// reminders es el dueño de reminder_instances: entrega hechos (cuántas tomas
// confirmadas, sin confirmar y pendientes por día local); el cálculo de
// porcentajes lo hace reports. No hay interpretación clínica (regla 7.1).
const { DateTime } = require('luxon');
const instances = require('../data/instances');

function createAdherenceService({ authClient, now }) {
  async function porDia(userId, dias) {
    const { zona_horaria: zona } = await authClient.getUser(userId);
    const ahora = now();
    const hoy = DateTime.fromJSDate(ahora, { zone: zona }).startOf('day');
    const primero = hoy.minus({ days: dias - 1 });
    const filas = await instances.conteoPorDia(
      userId, zona, primero.toJSDate(), hoy.plus({ days: 1 }).toJSDate(), ahora,
    );
    const porFecha = new Map(filas.map((f) => [f.fecha, f]));

    // Todos los días del rango, también los que no tuvieron tomas
    const resultado = [];
    for (let d = primero; d <= hoy; d = d.plus({ days: 1 })) {
      const fecha = d.toISODate();
      const f = porFecha.get(fecha);
      resultado.push({
        fecha,
        confirmadas: f?.confirmadas ?? 0,
        confirmadas_por_voz: f?.confirmadas_por_voz ?? 0,
        confirmadas_por_toque: f?.confirmadas_por_toque ?? 0,
        omitidas: f?.omitidas ?? 0,
        pendientes: f?.pendientes ?? 0,
      });
    }
    return { zona_horaria: zona, desde: primero.toISODate(), hasta: hoy.toISODate(), dias: resultado };
  }

  return { porDia };
}

module.exports = { createAdherenceService };
