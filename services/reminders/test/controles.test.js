// Controles de presión (Fase 6R.6a): tabla, generación, confirmación por canal,
// omisión silenciosa y aislamiento de la adherencia a la medicación.
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { getPool } = require('@rv/shared');
const { createContext, setup, reset, closePool, newUser, instancesOf } = require('./helpers');
const { VENTANA_MEDICION_DESPUES_MIN } = require('../src/jobs');

let ctx;
let u;
before(setup);
beforeEach(async () => {
  await reset();
  ctx = createContext(); // reloj fijo en 2026-10-10T10:00Z (07:00 en Buenos Aires)
  u = newUser();
});
after(closePool);

const base = (user) => `/reminders/users/${user.id}`;
const iso = (rows) => rows.map((r) => r.programado_para.toISOString());
const interno = { 'X-Internal-Token': 'token-interno-test' };

// 17:00 en Buenos Aires = 20:00Z
async function crearControl(body = {}, quien = u) {
  const res = await request(ctx.app).post(`${base(u)}/controles-presion`).set(quien.headers).send({
    hora: '17:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: 1, fecha_inicio: '2026-10-10', ...body,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body;
}

const controlesDe = async (userId) => (await instancesOf(userId)).filter((i) => i.tipo_origen === 'medicion_presion');

// --- Tabla --------------------------------------------------------------------

test('controles_presion tiene exactamente las columnas definidas por Ignacio', async () => {
  const { rows } = await getPool().query(
    `SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
      WHERE table_schema = 'reminders' AND table_name = 'controles_presion' ORDER BY ordinal_position`,
  );
  assert.deepEqual(rows.map((r) => [r.column_name, r.data_type, r.is_nullable]), [
    ['id', 'uuid', 'NO'],
    ['user_id', 'uuid', 'NO'],
    ['hora', 'time without time zone', 'NO'],
    ['frecuencia_tipo', 'text', 'NO'],
    ['cada_n_dias', 'smallint', 'YES'],
    ['dias_semana', 'ARRAY', 'YES'],
    ['fecha_inicio', 'date', 'NO'],
    ['activo', 'boolean', 'NO'],
    ['creado_por', 'uuid', 'NO'],
    ['created_at', 'timestamp with time zone', 'NO'],
    ['updated_at', 'timestamp with time zone', 'NO'],
  ]);
});

test('el CHECK de frecuencia rige en la base: el tipo y su parámetro van juntos', async () => {
  const insertar = (tipo, n, dias) => getPool().query(
    `INSERT INTO reminders.controles_presion (user_id, hora, frecuencia_tipo, cada_n_dias, dias_semana, fecha_inicio, creado_por)
     VALUES ($1, '17:00', $2, $3, $4, '2026-10-10', $1)`, [u.id, tipo, n, dias],
  );
  await insertar('cada_n_dias', 2, null);
  await insertar('dias_semana', null, [1, 3]);
  for (const [tipo, n, dias] of [
    ['cada_n_dias', null, null], ['cada_n_dias', 0, null], ['cada_n_dias', 2, [1]],
    ['dias_semana', null, null], ['dias_semana', 2, [1]], ['semanal', 2, null],
  ]) {
    await assert.rejects(insertar(tipo, n, dias), /check constraint/, `${tipo} ${n} ${dias}`);
  }
  // Pendiente de decisión de Ignacio: con dias_semana = '{}' el CHECK NO rechaza,
  // porque array_length('{}', 1) es NULL (no 0) y un CHECK en NULL deja pasar.
  // La API lo rechaza (dias_semana exige al menos un día), así que por los
  // endpoints no entra; la base sola, sí.
});

test('reminder_instances admite medicion_presion y automatico en las dos particiones', async () => {
  for (const cuando of ['2026-10-10T20:00:00Z', '2027-03-10T20:00:00Z']) {
    await getPool().query(
      `INSERT INTO reminders.reminder_instances (user_id, tipo_origen, origen_id, programado_para, estado, canal_confirmacion)
       VALUES ($1, 'medicion_presion', gen_random_uuid(), $2, 'confirmado', 'automatico')`, [u.id, cuando],
    );
    await assert.rejects(getPool().query(
      `INSERT INTO reminders.reminder_instances (user_id, tipo_origen, origen_id, programado_para)
       VALUES ($1, 'control', gen_random_uuid(), $2)`, [u.id, cuando],
    ), /check constraint/);
  }
});

// --- Alta, edición y baja -------------------------------------------------------

test('alta: guarda el control, registra quién lo creó y genera las instancias de 48 h', async () => {
  const c = await crearControl();
  assert.equal(c.hora, '17:00');
  assert.equal(c.creado_por, u.id);
  assert.equal(c.cada_n_dias, 1);
  assert.equal(c.dias_semana, null);
  assert.deepEqual(iso(await controlesDe(u.id)), ['2026-10-10T20:00:00.000Z', '2026-10-11T20:00:00.000Z']);
});

test('un acompañante (con gestion_completa, lo decide el gateway) queda como creado_por', async () => {
  const cuidador = newUser('cuidador');
  const c = await crearControl({ frecuencia_tipo: 'dias_semana', cada_n_dias: undefined, dias_semana: [6, 0, 6] }, cuidador);
  assert.equal(c.creado_por, cuidador.id);
  assert.equal(c.user_id, u.id);
  assert.deepEqual(c.dias_semana, [0, 6]); // sin repetidos y ordenados, como los remedios
  // 10/10/2026 es sábado y 11/10 domingo
  assert.deepEqual(iso(await controlesDe(u.id)), ['2026-10-10T20:00:00.000Z', '2026-10-11T20:00:00.000Z']);
});

test('cada 2 días se cuenta desde fecha_inicio', async () => {
  await crearControl({ cada_n_dias: 2, fecha_inicio: '2026-10-09' });
  assert.deepEqual(iso(await controlesDe(u.id)), ['2026-10-11T20:00:00.000Z']);
});

test('validación: sin frecuencia completa, sin valores por defecto, 400', async () => {
  const mal = [
    {}, // nada
    { hora: '17:00', fecha_inicio: '2026-10-10' }, // sin frecuencia: el sistema no la sugiere (regla 7.1)
    { hora: '17:00', frecuencia_tipo: 'cada_n_dias', fecha_inicio: '2026-10-10' }, // sin N
    { hora: '17:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: 0, fecha_inicio: '2026-10-10' },
    { hora: '17:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: 2, dias_semana: [1], fecha_inicio: '2026-10-10' },
    { hora: '17:00', frecuencia_tipo: 'dias_semana', dias_semana: [], fecha_inicio: '2026-10-10' },
    { hora: '17:00', frecuencia_tipo: 'dias_semana', dias_semana: [7], fecha_inicio: '2026-10-10' },
    { hora: '25:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: 1, fecha_inicio: '2026-10-10' },
    { hora: '17:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: 1 }, // sin fecha_inicio
    { hora: '17:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: 1, fecha_inicio: '2026-10-10', creado_por: u.id },
  ];
  for (const body of mal) {
    const r = await request(ctx.app).post(`${base(u)}/controles-presion`).set(u.headers).send(body);
    assert.equal(r.status, 400, JSON.stringify(body));
  }
});

test('editar la hora descarta las instancias futuras pendientes y regenera', async () => {
  const c = await crearControl();
  const r = await request(ctx.app).patch(`${base(u)}/controles-presion/${c.id}`).set(u.headers).send({ hora: '18:30' });
  assert.equal(r.status, 200);
  assert.equal(r.body.hora, '18:30');
  assert.ok(new Date(r.body.updated_at) >= new Date(c.updated_at));
  assert.deepEqual(iso(await controlesDe(u.id)), ['2026-10-10T21:30:00.000Z', '2026-10-11T21:30:00.000Z']);
});

test('cambiar el tipo de frecuencia deja en NULL el parámetro del otro tipo', async () => {
  const c = await crearControl();
  const r = await request(ctx.app).patch(`${base(u)}/controles-presion/${c.id}`).set(u.headers)
    .send({ frecuencia_tipo: 'dias_semana', dias_semana: [0] });
  assert.equal(r.status, 200);
  assert.equal(r.body.cada_n_dias, null);
  assert.deepEqual(r.body.dias_semana, [0]);
  // la frecuencia va completa: el tipo sin su parámetro no se acepta
  const mal = await request(ctx.app).patch(`${base(u)}/controles-presion/${c.id}`).set(u.headers).send({ frecuencia_tipo: 'cada_n_dias' });
  assert.equal(mal.status, 400);
});

test('baja: no aparece en la lista, se quitan sus instancias futuras y queda el historial', async () => {
  const c = await crearControl();
  assert.equal((await request(ctx.app).delete(`${base(u)}/controles-presion/${c.id}`).set(u.headers)).status, 204);
  assert.equal((await request(ctx.app).get(`${base(u)}/controles-presion`).set(u.headers)).body.length, 0);
  const todos = await request(ctx.app).get(`${base(u)}/controles-presion?incluirInactivos=true`).set(u.headers);
  assert.equal(todos.body[0].activo, false);
  assert.equal((await controlesDe(u.id)).length, 0);
});

test('aislamiento: un control no es accesible bajo otro userId', async () => {
  const c = await crearControl();
  const otro = newUser();
  assert.equal((await request(ctx.app).get(`/reminders/users/${otro.id}/controles-presion/${c.id}`).set(otro.headers)).status, 404);
});

// --- Feed y confirmación ----------------------------------------------------------

test('feed: el control aparece con su configuración y sin valores de salud', async () => {
  await crearControl();
  const r = await request(ctx.app).get(`${base(u)}/feed`).set(u.headers);
  const item = r.body.find((i) => i.tipo_origen === 'medicion_presion');
  assert.deepEqual(item.detalle, { hora: '17:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: 1, dias_semana: null });
});

test('confirmar un control: automatico, toque o voz; nunca publica toma_confirmada', async () => {
  await crearControl();
  const [hoy, manana] = await controlesDe(u.id);
  ctx.clock.current = new Date('2026-10-11T21:00:00Z');
  const auto = await request(ctx.app).post(`${base(u)}/instances/${hoy.id}/confirm`).set(u.headers)
    .send({ canal: 'automatico', confirmado_en: '2026-10-10T20:10:00Z' });
  assert.equal(auto.status, 200);
  assert.equal(auto.body.canal_confirmacion, 'automatico');
  const toque = await request(ctx.app).post(`${base(u)}/instances/${manana.id}/confirm`).set(u.headers).send({ canal: 'toque' });
  assert.equal(toque.body.canal_confirmacion, 'toque'); // autorreporte sin registro (A3)
  assert.deepEqual(ctx.events, []); // ni prediction ni notifications se enteran
});

test('un remedio nunca se confirma como automatico', async () => {
  await request(ctx.app).post(`${base(u)}/medications`).set(u.headers).send({ nombre: 'Enalapril', horarios: [{ hora: '08:00' }] });
  const [toma] = (await instancesOf(u.id)).filter((i) => i.tipo_origen === 'medicacion');
  const r = await request(ctx.app).post(`${base(u)}/instances/${toma.id}/confirm`).set(u.headers).send({ canal: 'automatico' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, 'VALIDATION_ERROR');
  assert.equal((await instancesOf(u.id)).find((i) => i.id === toma.id).estado, 'pendiente');
});

// --- Omisión silenciosa (A2) ---------------------------------------------------------

test('al cerrarse la ventana (4 h), el control pasa a omitido sin ningún evento', async () => {
  assert.equal(VENTANA_MEDICION_DESPUES_MIN, 240);
  await crearControl(); // 20:00Z
  ctx.clock.current = new Date('2026-10-10T23:59:00Z'); // 3 h 59 min después: sigue abierta
  await ctx.jobs.runOmission();
  assert.equal((await controlesDe(u.id))[0].estado, 'pendiente');
  ctx.clock.current = new Date('2026-10-11T00:00:00Z'); // 4 h después
  await ctx.jobs.runOmission();
  assert.equal((await controlesDe(u.id))[0].estado, 'omitido');
  assert.deepEqual(ctx.events, []); // nunca toma_omitida: no avisa al acompañante (D8)
});

test('la omisión de remedios sigue publicando toma_omitida, aunque haya controles', async () => {
  await crearControl();
  await request(ctx.app).post(`${base(u)}/medications`).set(u.headers).send({ nombre: 'Enalapril', horarios: [{ hora: '08:00' }] });
  ctx.clock.current = new Date('2026-10-11T00:00:00Z');
  assert.equal(await ctx.jobs.runOmission(), 1);
  assert.deepEqual(ctx.events.map((e) => [e.type, e.payload.medication_id !== undefined]), [['reminders.toma_omitida', true]]);
});

test('una lectura tardía cumple igual un control ya omitido', async () => {
  await crearControl();
  ctx.clock.current = new Date('2026-10-11T02:00:00Z');
  await ctx.jobs.runOmission();
  const [c] = await controlesDe(u.id);
  assert.equal(c.estado, 'omitido');
  const r = await request(ctx.app).post(`${base(u)}/instances/${c.id}/confirm`).set(u.headers)
    .send({ canal: 'automatico', confirmado_en: '2026-10-10T21:00:00Z' });
  assert.equal(r.body.estado, 'confirmado');
  assert.deepEqual(ctx.events, []);
});

// --- Aislamiento de la adherencia a la medicación --------------------------------------

test('los controles no cuentan en la adherencia, ni en los datos de prediction', async () => {
  await request(ctx.app).post(`${base(u)}/medications`).set(u.headers).send({ nombre: 'Enalapril', horarios: [{ hora: '08:00' }] });
  await crearControl({ hora: '09:30' }); // 12:30Z, pendiente y próximo
  // La toma de las 08:00 (11:00Z) confirmada, y un control de las 08:30 (11:30Z) cumplido por una lectura
  await getPool().query(`UPDATE reminders.reminder_instances SET estado = 'confirmado', canal_confirmacion = 'toque',
                           confirmado_en = programado_para WHERE user_id = $1 AND programado_para = '2026-10-10T11:00:00Z'`, [u.id]);
  await getPool().query(
    `INSERT INTO reminders.reminder_instances (user_id, tipo_origen, origen_id, programado_para, estado, canal_confirmacion, confirmado_en)
     VALUES ($1, 'medicion_presion', gen_random_uuid(), '2026-10-10T11:30:00Z', 'confirmado', 'automatico', '2026-10-10T11:35:00Z')`,
    [u.id],
  );
  ctx.clock.current = new Date('2026-10-10T12:00:00Z');

  const adh = (await request(ctx.app).get(`/internal/users/${u.id}/adherencia?dias=1`).set(interno)).body;
  assert.deepEqual(adh.dias.map((d) => d.confirmadas), [1]); // la toma; el control no
  const resueltas = (await request(ctx.app).get(`/internal/users/${u.id}/tomas-resueltas?dias=1`).set(interno)).body;
  assert.equal(resueltas.tomas.length, 1);
  const proximas = (await request(ctx.app).get('/internal/tomas-proximas?desde_min=0&hasta_min=1440').set(interno)).body;
  assert.ok(proximas.length > 0);
  assert.ok(proximas.every((t) => t.medicamento === 'Enalapril')); // el control de las 12:30Z no aparece
});
