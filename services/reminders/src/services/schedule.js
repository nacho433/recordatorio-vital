// Cálculo de ocurrencias (funciones puras, sin base de datos).
// Los horarios de medicación son hora local del usuario; se convierten a
// instantes UTC con su zona horaria IANA, respetando cambios de horario.
const { DateTime, IANAZone } = require('luxon');

// Anticipaciones con que se recuerda una cita
const APPOINTMENT_NOTICES_H = [24, 2];

const DAY_MS = 24 * 60 * 60 * 1000;

// Instante UTC de una hora local en una zona, determinista: no depende del día
// en que corre el código (DateTime.fromObject adivina con el desfase de HOY, y
// una hora repetida caía en una u otra ocurrencia según la época del año).
// Se prueban los desfases vigentes un día antes y un día después, y vale el que
// la zona confirma para ese instante:
// - un solo instante válido: el caso normal;
// - dos válidos (atraso, la hora ocurre dos veces): la PRIMERA ocurrencia;
// - ninguno (adelanto, la hora no existe): se interpreta con el desfase previo
//   al salto, o sea que la toma se corre hacia adelante lo que dura el salto
//   (02:30 inexistente → 03:30) y no se pierde.
function localTimeToInstant({ year, month, day, hour, minute }, tz) {
  const zone = IANAZone.create(tz);
  const wall = Date.UTC(year, month - 1, day, hour, minute); // la hora local leída como si fuera UTC
  const before = zone.offset(wall - DAY_MS);
  const after = zone.offset(wall + DAY_MS);
  const valid = [...new Set([before, after])]
    .map((offset) => ({ offset, ts: wall - offset * 60000 }))
    .filter(({ offset, ts }) => zone.offset(ts) === offset)
    .map(({ ts }) => ts);
  return new Date(valid.length ? Math.min(...valid) : wall - before * 60000);
}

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
      // Cambios de horario resueltos de forma determinista (ver localTimeToInstant)
      const at = localTimeToInstant({ year: day.year, month: day.month, day: day.day, hour: h, minute: m }, tz);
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

module.exports = { medicationOccurrences, appointmentNotices, localTimeToInstant, APPOINTMENT_NOTICES_H };
