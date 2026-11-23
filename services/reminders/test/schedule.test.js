const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Settings } = require('luxon');
const {
  medicationOccurrences, controlOccurrences, appointmentNotices, localTimeToInstant, diasEntre,
} = require('../src/services/schedule');

// --- Controles de presión (6R.6a): mismo recorrido de días que los remedios ---

test('control cada N días: cuenta desde fecha_inicio, por fecha local', () => {
  const from = new Date('2026-10-10T00:00:00Z');
  const to = new Date('2026-10-17T23:59:00Z');
  const control = { hora: '17:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: 2, fecha_inicio: '2026-10-09' };
  // 9/10 es el día 0: tocan 11, 13, 15 y 17 (17:00 en Buenos Aires = 20:00Z)
  assert.deepEqual(iso(controlOccurrences(control, 'America/Argentina/Buenos_Aires', from, to)), [
    '2026-10-11T20:00:00.000Z', '2026-10-13T20:00:00.000Z', '2026-10-15T20:00:00.000Z', '2026-10-17T20:00:00.000Z',
  ]);
});

test('control cada 1 día = todos los días, y nada antes de fecha_inicio', () => {
  const from = new Date('2026-10-10T00:00:00Z');
  const to = new Date('2026-10-13T23:59:00Z');
  const control = { hora: '09:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: 1, fecha_inicio: '2026-10-12' };
  assert.deepEqual(iso(controlOccurrences(control, 'UTC', from, to)), ['2026-10-12T09:00:00.000Z', '2026-10-13T09:00:00.000Z']);
});

test('control por días de la semana: la misma convención que los remedios (0 = domingo)', () => {
  const from = new Date('2026-10-09T00:00:00Z');
  const to = new Date('2026-10-14T00:00:00Z');
  const control = { hora: '12:00', frecuencia_tipo: 'dias_semana', dias_semana: [0], fecha_inicio: '2026-10-01' };
  assert.deepEqual(
    iso(controlOccurrences(control, 'UTC', from, to)),
    iso(medicationOccurrences({ hora: '12:00', dias_semana: [0] }, 'UTC', from, to)),
  );
});

test('cada N días a través de un cambio de horario: el ciclo no se corre y la hora local se mantiene', () => {
  // Madrid adelanta el reloj el 29/03/2026 (02:00 → 03:00): ese día dura 23 h
  const from = new Date('2026-03-26T00:00:00Z');
  const to = new Date('2026-04-01T23:59:00Z');
  const control = { hora: '08:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: 2, fecha_inicio: '2026-03-26' };
  // 08:00 local: UTC+1 antes del cambio (07:00Z) y UTC+2 después (06:00Z)
  assert.deepEqual(iso(controlOccurrences(control, 'Europe/Madrid', from, to)), [
    '2026-03-26T07:00:00.000Z', '2026-03-28T07:00:00.000Z', '2026-03-30T06:00:00.000Z', '2026-04-01T06:00:00.000Z',
  ]);
  assert.equal(diasEntre('2026-03-28', '2026-03-30'), 2); // por fecha, aunque pasaron 47 h
});

const iso = (dates) => dates.map((d) => d.toISOString());
const TODOS = [0, 1, 2, 3, 4, 5, 6];

test('hora local de Buenos Aires (UTC-3) se convierte a UTC', () => {
  const from = new Date('2026-10-10T00:00:00Z');
  const to = new Date('2026-10-11T23:59:00Z');
  const out = medicationOccurrences({ hora: '08:00', dias_semana: TODOS }, 'America/Argentina/Buenos_Aires', from, to);
  assert.deepEqual(iso(out), ['2026-10-10T11:00:00.000Z', '2026-10-11T11:00:00.000Z']);
});

test('respeta dias_semana (0 = domingo)', () => {
  // 2026-10-11 es domingo
  const from = new Date('2026-10-09T00:00:00Z');
  const to = new Date('2026-10-14T00:00:00Z');
  const out = medicationOccurrences({ hora: '12:00', dias_semana: [0] }, 'UTC', from, to);
  assert.deepEqual(iso(out), ['2026-10-11T12:00:00.000Z']);
});

test('respeta fecha_inicio y fecha_fin (en fecha local)', () => {
  const from = new Date('2026-10-01T00:00:00Z');
  const to = new Date('2026-10-10T00:00:00Z');
  const out = medicationOccurrences(
    { hora: '09:00', dias_semana: TODOS, fecha_inicio: '2026-10-03', fecha_fin: '2026-10-04' }, 'UTC', from, to,
  );
  assert.deepEqual(iso(out), ['2026-10-03T09:00:00.000Z', '2026-10-04T09:00:00.000Z']);
});

test('cambio de horario: mantiene la hora local antes y después', () => {
  // Nueva York pasa de EST (UTC-5) a EDT (UTC-4) el 2026-03-08
  const from = new Date('2026-03-07T00:00:00Z');
  const to = new Date('2026-03-09T23:00:00Z');
  const out = medicationOccurrences({ hora: '08:00', dias_semana: TODOS }, 'America/New_York', from, to);
  assert.deepEqual(iso(out), ['2026-03-07T13:00:00.000Z', '2026-03-08T12:00:00.000Z', '2026-03-09T12:00:00.000Z']);
});

// Cambios de horario con la fecha de "hoy" CONGELADA, y en dos épocas del año:
// el resultado no puede depender del día en que corren los tests (antes,
// luxon adivinaba con el desfase de hoy y la hora repetida cambiaba de
// ocurrencia entre octubre y noviembre).
const HOY = { verano_ny: '2026-07-15T12:00:00Z', invierno_ny: '2026-12-15T12:00:00Z' };

function conHoy(instante, fn) {
  const original = Settings.now;
  Settings.now = () => Date.parse(instante);
  try {
    return fn();
  } finally {
    Settings.now = original;
  }
}

for (const [epoca, hoy] of Object.entries(HOY)) {
  test(`cambio de horario (hoy en ${epoca}): una hora inexistente se corre hacia adelante y no se pierde la toma`, () => {
    // 02:30 no existe el 2026-03-08 en Nueva York (de 02:00 salta a 03:00)
    const out = conHoy(hoy, () => medicationOccurrences(
      { hora: '02:30', dias_semana: TODOS }, 'America/New_York',
      new Date('2026-03-08T00:00:00Z'), new Date('2026-03-08T23:00:00Z'),
    ));
    assert.deepEqual(iso(out), ['2026-03-08T07:30:00.000Z']); // 03:30 EDT: corrida lo que dura el salto
  });

  test(`cambio de horario (hoy en ${epoca}): una hora repetida genera una sola toma, la primera`, () => {
    // 01:30 ocurre dos veces el 2026-11-01 en Nueva York
    const out = conHoy(hoy, () => medicationOccurrences(
      { hora: '01:30', dias_semana: TODOS }, 'America/New_York',
      new Date('2026-11-01T00:00:00Z'), new Date('2026-11-01T23:00:00Z'),
    ));
    assert.deepEqual(iso(out), ['2026-11-01T05:30:00.000Z']); // primera ocurrencia (EDT), no la de EST (06:30Z)
  });

  test(`cambio de horario (hoy en ${epoca}): los días normales alrededor no cambian`, () => {
    const out = conHoy(hoy, () => medicationOccurrences(
      { hora: '08:00', dias_semana: TODOS }, 'America/New_York',
      new Date('2026-10-31T00:00:00Z'), new Date('2026-11-02T23:00:00Z'),
    ));
    assert.deepEqual(iso(out), ['2026-10-31T12:00:00.000Z', '2026-11-01T13:00:00.000Z', '2026-11-02T13:00:00.000Z']);
  });
}

test('cambio de horario en otra zona y otro horario de salto (Madrid, 2026)', () => {
  conHoy(HOY.invierno_ny, () => {
    // 02:30 no existe el 2026-03-29 (02:00 → 03:00): se corre a 03:30 CEST
    assert.equal(localTimeToInstant({ year: 2026, month: 3, day: 29, hour: 2, minute: 30 }, 'Europe/Madrid').toISOString(),
      '2026-03-29T01:30:00.000Z');
    // 02:30 ocurre dos veces el 2026-10-25 (03:00 → 02:00): la primera es en CEST
    assert.equal(localTimeToInstant({ year: 2026, month: 10, day: 25, hour: 2, minute: 30 }, 'Europe/Madrid').toISOString(),
      '2026-10-25T00:30:00.000Z');
  });
});

test('una zona sin cambio de horario no se ve afectada (Buenos Aires)', () => {
  for (const hoy of Object.values(HOY)) {
    assert.equal(conHoy(hoy, () => localTimeToInstant({ year: 2026, month: 11, day: 1, hour: 1, minute: 30 },
      'America/Argentina/Buenos_Aires')).toISOString(), '2026-11-01T04:30:00.000Z');
  }
});

test('avisos de cita: 24 h, 2 h y 30 min antes, solo dentro de la ventana', () => {
  const cita = new Date('2026-10-12T15:00:00Z');
  const all = appointmentNotices(cita, new Date('2026-10-10T00:00:00Z'), new Date('2026-10-13T00:00:00Z'));
  assert.deepEqual(iso(all), ['2026-10-11T15:00:00.000Z', '2026-10-12T13:00:00.000Z', '2026-10-12T14:30:00.000Z']);
  const solo2h = appointmentNotices(cita, new Date('2026-10-12T00:00:00Z'), new Date('2026-10-13T00:00:00Z'));
  assert.deepEqual(iso(solo2h), ['2026-10-12T13:00:00.000Z', '2026-10-12T14:30:00.000Z']);
});
