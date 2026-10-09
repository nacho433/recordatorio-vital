const { test } = require('node:test');
const assert = require('node:assert/strict');
const { medicationOccurrences, appointmentNotices } = require('../src/services/schedule');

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

test('cambio de horario: una hora inexistente se corre hacia adelante y no se pierde la toma', () => {
  // 02:30 no existe el 2026-03-08 en Nueva York (de 02:00 salta a 03:00)
  const from = new Date('2026-03-08T00:00:00Z');
  const to = new Date('2026-03-08T23:00:00Z');
  const out = medicationOccurrences({ hora: '02:30', dias_semana: TODOS }, 'America/New_York', from, to);
  assert.deepEqual(iso(out), ['2026-03-08T07:30:00.000Z']); // 03:30 EDT
});

test('cambio de horario: una hora repetida genera una sola toma', () => {
  // 01:30 ocurre dos veces el 2026-11-01 en Nueva York
  const from = new Date('2026-11-01T00:00:00Z');
  const to = new Date('2026-11-01T23:00:00Z');
  const out = medicationOccurrences({ hora: '01:30', dias_semana: TODOS }, 'America/New_York', from, to);
  assert.equal(out.length, 1);
  assert.equal(out[0].toISOString(), '2026-11-01T05:30:00.000Z'); // primera ocurrencia (EDT)
});

test('avisos de cita: 24 h y 2 h antes, solo dentro de la ventana', () => {
  const cita = new Date('2026-10-12T15:00:00Z');
  const all = appointmentNotices(cita, new Date('2026-10-10T00:00:00Z'), new Date('2026-10-13T00:00:00Z'));
  assert.deepEqual(iso(all), ['2026-10-11T15:00:00.000Z', '2026-10-12T13:00:00.000Z']);
  const solo2h = appointmentNotices(cita, new Date('2026-10-12T00:00:00Z'), new Date('2026-10-13T00:00:00Z'));
  assert.deepEqual(iso(solo2h), ['2026-10-12T13:00:00.000Z']);
});
