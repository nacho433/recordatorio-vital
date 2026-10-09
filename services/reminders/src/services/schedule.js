// Cálculo de ocurrencias (funciones puras, sin base de datos).
// Los horarios de medicación son hora local del usuario; se convierten a
// instantes UTC con su zona horaria IANA, respetando cambios de horario.
const { DateTime } = require('luxon');

// Anticipaciones con que se recuerda una cita
const APPOINTMENT_NOTICES_H = [24, 2];

// dias_semana usa 0 = domingo … 6 = sábado (convención de Date.getDay)
function medicationOccurrences({ hora, dias_semana, fecha_inicio, fecha_fin }, tz, from, to) {
  const [h, m] = hora.split(':').map(Number);
  const out = [];
  let day = DateTime.fromJSDate(from, { zone: tz }).startOf('day');
  const last = DateTime.fromJSDate(to, { zone: tz }).startOf('day');
  while (day <= last) {
    const iso = day.toISODate();
    const inRange = (!fecha_inicio || iso >= fecha_inicio) && (!fecha_fin || iso <= fecha_fin);
    if (inRange && dias_semana.includes(day.weekday % 7)) {
      // Si la hora no existe ese día (salto de horario), luxon la corre hacia adelante;
      // si existe dos veces (atraso), toma la primera
      const at = DateTime.fromObject(
        { year: day.year, month: day.month, day: day.day, hour: h, minute: m },
        { zone: tz },
      ).toJSDate();
      if (at >= from && at <= to) out.push(at);
    }
    day = day.plus({ days: 1 });
  }
  return out;
}

function appointmentNotices(fechaHora, from, to) {
  return APPOINTMENT_NOTICES_H
    .map((hours) => new Date(fechaHora.getTime() - hours * 3600 * 1000))
    .filter((at) => at >= from && at <= to);
}

module.exports = { medicationOccurrences, appointmentNotices, APPOINTMENT_NOTICES_H };
