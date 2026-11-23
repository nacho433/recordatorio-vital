const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createContext, setup, reset, closePool, newUser, instancesOf } = require('./helpers');

let ctx;
let u;

before(setup);
beforeEach(async () => {
  await reset();
  ctx = createContext(); // reloj fijo en 2026-10-10T10:00Z
  u = newUser();
});
after(closePool);

const base = (user) => `/reminders/users/${user.id}`;
const iso = (rows) => rows.map((r) => r.programado_para.toISOString());

// 08:00 y 20:00 en Buenos Aires = 11:00Z y 23:00Z
async function createMed(body = {}) {
  const res = await request(ctx.app).post(`${base(u)}/medications`).set(u.headers).send({
    nombre: 'Enalapril', dosis: '10 mg', horarios: [{ hora: '08:00' }, { hora: '20:00' }], ...body,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body;
}

test('sin JWT responde 401', async () => {
  assert.equal((await request(ctx.app).get(`${base(u)}/medications`)).status, 401);
});

test('alta de medicamento: guarda horarios y genera las instancias de las próximas 48 h', async () => {
  const med = await createMed();
  assert.deepEqual(med.horarios.map((h) => h.hora), ['08:00', '20:00']);
  assert.deepEqual(med.horarios[0].dias_semana, [0, 1, 2, 3, 4, 5, 6]);

  const inst = await instancesOf(u.id);
  assert.deepEqual(iso(inst), [
    '2026-10-10T11:00:00.000Z', '2026-10-10T23:00:00.000Z',
    '2026-10-11T11:00:00.000Z', '2026-10-11T23:00:00.000Z',
  ]);
  assert.ok(inst.every((i) => i.estado === 'pendiente' && i.origen_id === med.id));
});

test('generación idempotente: correrla de nuevo no duplica', async () => {
  await createMed();
  assert.equal(await ctx.jobs.runGeneration(), 0);
  assert.equal((await instancesOf(u.id)).length, 4);
  // al avanzar el reloj, la ventana móvil agrega solo lo nuevo
  ctx.clock.current = new Date('2026-10-11T10:00:00Z');
  assert.equal(await ctx.jobs.runGeneration(), 2);
  assert.equal((await instancesOf(u.id)).length, 6);
});

test('usa la zona horaria del usuario', async () => {
  ctx.zonas.set(u.id, 'Europe/Madrid'); // UTC+2 en octubre
  await createMed({ horarios: [{ hora: '08:00' }] });
  assert.deepEqual(iso(await instancesOf(u.id)), ['2026-10-11T06:00:00.000Z', '2026-10-12T06:00:00.000Z']);
});

test('validación: hora y fechas inválidas devuelven 400', async () => {
  const r1 = await request(ctx.app).post(`${base(u)}/medications`).set(u.headers)
    .send({ nombre: 'X', horarios: [{ hora: '25:00' }] });
  assert.equal(r1.status, 400);
  const r2 = await request(ctx.app).post(`${base(u)}/medications`).set(u.headers)
    .send({ nombre: 'X', horarios: [{ hora: '08:00' }], fecha_inicio: '2026-10-10', fecha_fin: '2026-10-01' });
  assert.equal(r2.status, 400);
  const r3 = await request(ctx.app).post(`${base(u)}/medications`).set(u.headers).send({ nombre: 'X', horarios: [] });
  assert.equal(r3.status, 400);
});

test('editar horarios descarta las instancias futuras pendientes y regenera', async () => {
  const med = await createMed();
  const res = await request(ctx.app).patch(`${base(u)}/medications/${med.id}`).set(u.headers)
    .send({ horarios: [{ hora: '09:30' }] });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.horarios.map((h) => h.hora), ['09:30']);
  assert.deepEqual(iso(await instancesOf(u.id)), ['2026-10-10T12:30:00.000Z', '2026-10-11T12:30:00.000Z']);
});

test('baja de medicamento: no aparece en la lista y se quitan sus instancias futuras', async () => {
  const med = await createMed();
  assert.equal((await request(ctx.app).delete(`${base(u)}/medications/${med.id}`).set(u.headers)).status, 204);
  assert.equal((await request(ctx.app).get(`${base(u)}/medications`).set(u.headers)).body.length, 0);
  const todos = await request(ctx.app).get(`${base(u)}/medications?incluirInactivos=true`).set(u.headers);
  assert.equal(todos.body[0].activo, false);
  assert.equal((await instancesOf(u.id)).length, 0);
});

test('aislamiento: un medicamento no es accesible bajo otro userId', async () => {
  const med = await createMed();
  const otro = newUser();
  const res = await request(ctx.app).get(`/reminders/users/${otro.id}/medications/${med.id}`).set(otro.headers);
  assert.equal(res.status, 404);
});

test('si auth no responde, el alta funciona y el job genera después', async () => {
  ctx.auth.down = true;
  await createMed();
  assert.equal((await instancesOf(u.id)).length, 0);
  ctx.auth.down = false;
  await ctx.jobs.runGeneration();
  assert.equal((await instancesOf(u.id)).length, 4);
});

test('feed: tomas y avisos de cita ordenados, con el detalle para mostrar', async () => {
  await createMed({ horarios: [{ hora: '08:00' }] });
  const cita = await request(ctx.app).post(`${base(u)}/appointments`).set(u.headers).send({
    categoria: 'consulta', titulo: 'Cardiólogo', lugar: 'Hospital', fecha_hora: '2026-10-11T18:00:00Z',
  });
  assert.equal(cita.status, 201);

  const res = await request(ctx.app).get(`${base(u)}/feed`).set(u.headers)
    .query({ from: '2026-10-10T00:00:00Z', to: '2026-10-13T00:00:00Z' });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.map((i) => [i.tipo_origen, i.programado_para]), [
    ['medicacion', '2026-10-10T11:00:00.000Z'],
    ['cita', '2026-10-10T18:00:00.000Z'], // 24 h antes
    ['medicacion', '2026-10-11T11:00:00.000Z'],
    ['cita', '2026-10-11T16:00:00.000Z'], // 2 h antes
    ['cita', '2026-10-11T17:30:00.000Z'], // 30 min antes
  ]);
  assert.equal(res.body[0].detalle.nombre, 'Enalapril');
  assert.equal(res.body[1].detalle.titulo, 'Cardiólogo');

  const rango = await request(ctx.app).get(`${base(u)}/feed`).set(u.headers)
    .query({ from: '2026-01-01T00:00:00Z', to: '2026-12-31T00:00:00Z' });
  assert.equal(rango.status, 400);
});

test('confirmar: registra canal y momento, publica una vez y es idempotente', async () => {
  await createMed();
  const [primera] = await instancesOf(u.id);
  const url = `${base(u)}/instances/${primera.id}/confirm`;

  ctx.clock.current = new Date('2026-10-10T11:10:00Z');
  // instante del dispositivo, en hora local con offset
  const r1 = await request(ctx.app).post(url).set(u.headers).send({ canal: 'voz', confirmado_en: '2026-10-10T08:05:00-03:00' });
  assert.equal(r1.status, 200);
  assert.equal(r1.body.estado, 'confirmado');
  assert.equal(r1.body.canal_confirmacion, 'voz');
  assert.equal(r1.body.confirmado_en, '2026-10-10T11:05:00.000Z');

  const r2 = await request(ctx.app).post(url).set(u.headers).send({ canal: 'toque' });
  assert.equal(r2.status, 200);
  assert.equal(r2.body.canal_confirmacion, 'voz');

  const confirmadas = ctx.events.filter((e) => e.type === 'reminders.toma_confirmada');
  assert.equal(confirmadas.length, 1);
  assert.equal(confirmadas[0].payload.user_id, u.id);
  assert.equal(confirmadas[0].payload.estado_anterior, 'pendiente');
});

test('confirmar: rechaza instantes futuros, canal inválido e instancias ajenas', async () => {
  await createMed();
  const [primera] = await instancesOf(u.id);
  const url = `${base(u)}/instances/${primera.id}/confirm`;
  assert.equal((await request(ctx.app).post(url).set(u.headers).send({ canal: 'toque', confirmado_en: '2026-10-10T12:00:00Z' })).status, 400);
  assert.equal((await request(ctx.app).post(url).set(u.headers).send({ canal: 'telepatia' })).status, 400);
  const otro = newUser();
  const ajena = await request(ctx.app).post(`/reminders/users/${otro.id}/instances/${primera.id}/confirm`).set(otro.headers).send({ canal: 'toque' });
  assert.equal(ajena.status, 404);
});

test('omisión: toma vencida sin confirmar pasa a omitido y publica una sola vez', async () => {
  await createMed();
  ctx.clock.current = new Date('2026-10-10T12:00:00Z'); // 1 h después de la toma de 11:00Z
  assert.equal(await ctx.jobs.runOmission(), 1);
  assert.equal(await ctx.jobs.runOmission(), 0);

  const omitidas = ctx.events.filter((e) => e.type === 'reminders.toma_omitida');
  assert.equal(omitidas.length, 1);
  assert.equal(omitidas[0].payload.programado_para.toISOString(), '2026-10-10T11:00:00.000Z');
  const [primera] = await instancesOf(u.id);
  assert.equal(primera.estado, 'omitido');
});

test('confirmación tardía (offline): una toma omitida puede confirmarse', async () => {
  await createMed();
  ctx.clock.current = new Date('2026-10-10T12:30:00Z');
  await ctx.jobs.runOmission();
  const [primera] = await instancesOf(u.id);

  const res = await request(ctx.app).post(`${base(u)}/instances/${primera.id}/confirm`).set(u.headers)
    .send({ canal: 'toque', confirmado_en: '2026-10-10T11:05:00Z' });
  assert.equal(res.body.estado, 'confirmado');
  const ev = ctx.events.find((e) => e.type === 'reminders.toma_confirmada');
  assert.equal(ev.payload.estado_anterior, 'omitido');
});

test('citas: el aviso se publica al llegar su momento, una vez; no se confirma como toma', async () => {
  const cita = await request(ctx.app).post(`${base(u)}/appointments`).set(u.headers).send({
    categoria: 'estudio', titulo: 'Análisis de sangre', fecha_hora: '2026-10-11T16:00:00Z',
  });
  const avisos = await instancesOf(u.id);
  assert.deepEqual(iso(avisos), ['2026-10-10T16:00:00.000Z', '2026-10-11T14:00:00.000Z', '2026-10-11T15:30:00.000Z']);

  const conf = await request(ctx.app).post(`${base(u)}/instances/${avisos[0].id}/confirm`).set(u.headers).send({ canal: 'toque' });
  assert.equal(conf.status, 409);

  assert.equal(await ctx.jobs.runAppointmentNotices(), 0);
  ctx.clock.current = new Date('2026-10-10T16:00:30Z');
  assert.equal(await ctx.jobs.runAppointmentNotices(), 1);
  assert.equal(await ctx.jobs.runAppointmentNotices(), 0);

  const ev = ctx.events.find((e) => e.type === 'reminders.cita_proxima');
  assert.equal(ev.payload.appointment_id, cita.body.id);
  assert.equal(ev.payload.anticipacion_horas, 24);
  assert.equal(ev.payload.anticipacion_minutos, 24 * 60);
});

test('citas: reprogramar rehace los avisos y cancelar los quita', async () => {
  const cita = await request(ctx.app).post(`${base(u)}/appointments`).set(u.headers).send({
    categoria: 'consulta', titulo: 'Clínico', fecha_hora: '2026-10-11T16:00:00Z',
  });
  const url = `${base(u)}/appointments/${cita.body.id}`;
  await request(ctx.app).patch(url).set(u.headers).send({ fecha_hora: '2026-10-11T20:00:00Z' });
  assert.deepEqual(iso(await instancesOf(u.id)), ['2026-10-10T20:00:00.000Z', '2026-10-11T18:00:00.000Z', '2026-10-11T19:30:00.000Z']);

  const del = await request(ctx.app).delete(url).set(u.headers);
  assert.equal(del.body.estado, 'cancelada');
  assert.equal((await instancesOf(u.id)).length, 0);

  const list = await request(ctx.app).get(`${base(u)}/appointments`).set(u.headers);
  assert.equal(list.body.length, 1);
});
