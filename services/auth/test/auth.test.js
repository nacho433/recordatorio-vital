const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { verifyAccessToken, getPool } = require('@rv/shared');
const { app, setup, reset, closePool, registerUser, bearer } = require('./helpers');

before(setup);
beforeEach(reset);
after(closePool);

test('register: crea el usuario, su perfil por defecto y devuelve tokens', async () => {
  const res = await request(app).post('/auth/register').send({
    nombre_completo: 'Rosa Pérez',
    email: '  Rosa@Test.com ',
    password: 'clave-segura-1',
    rol: 'adulto_mayor',
    fecha_nacimiento: '1948-03-12',
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.user.email, 'rosa@test.com');
  assert.equal(res.body.user.fecha_nacimiento, '1948-03-12');
  assert.equal(res.body.user.zona_horaria, 'America/Argentina/Buenos_Aires');
  assert.equal(res.body.user.password_hash, undefined);

  const claims = verifyAccessToken(res.body.accessToken);
  assert.equal(claims.sub, res.body.user.id);
  assert.equal(claims.rol, 'adulto_mayor');

  const perfil = await request(app).get('/accessibility-profile').set(bearer(res.body.accessToken));
  assert.equal(perfil.body.nivel_soporte, 'estandar');
  assert.equal(perfil.body.escala_fuente, 1);
});

test('register: la contraseña se guarda hasheada', async () => {
  const u = await registerUser();
  const { rows } = await getPool().query('SELECT password_hash FROM auth.users WHERE id = $1', [u.user.id]);
  assert.notEqual(rows[0].password_hash, u.password);
  assert.match(rows[0].password_hash, /^\$2[aby]\$/);
});

test('register: valida entrada, no permite rol admin y rechaza email duplicado', async () => {
  const bad = await request(app).post('/auth/register').send({ email: 'x', password: '123', rol: 'admin' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'VALIDATION_ERROR');

  const tz = await request(app).post('/auth/register').send({
    nombre_completo: 'A', email: 'tz@test.com', password: 'clave-segura-1', rol: 'cuidador', zona_horaria: 'Marte/Olympus',
  });
  assert.equal(tz.status, 400);

  const u = await registerUser();
  const dup = await request(app).post('/auth/register').send({
    nombre_completo: 'Otra', email: u.user.email, password: 'clave-segura-1', rol: 'cuidador',
  });
  assert.equal(dup.status, 409);
});

test('login: credenciales correctas devuelven tokens; incorrectas, el mismo error genérico', async () => {
  const u = await registerUser();
  const ok = await request(app).post('/auth/login').send({ email: u.user.email, password: u.password });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.accessToken && ok.body.refreshToken);

  const malaClave = await request(app).post('/auth/login').send({ email: u.user.email, password: 'otra-clave' });
  const noExiste = await request(app).post('/auth/login').send({ email: 'nadie@test.com', password: 'otra-clave' });
  assert.equal(malaClave.status, 401);
  assert.deepEqual(malaClave.body, noExiste.body);
});

test('refresh: rota el token; el anterior deja de servir', async () => {
  const u = await registerUser();
  const r1 = await request(app).post('/auth/refresh').send({ refreshToken: u.refreshToken });
  assert.equal(r1.status, 200);
  assert.notEqual(r1.body.refreshToken, u.refreshToken);

  const reuso = await request(app).post('/auth/refresh').send({ refreshToken: u.refreshToken });
  assert.equal(reuso.status, 401);

  const r2 = await request(app).post('/auth/refresh').send({ refreshToken: r1.body.refreshToken });
  assert.equal(r2.status, 200);
});

test('refresh: un token vencido no sirve', async () => {
  const u = await registerUser();
  await getPool().query("UPDATE auth.auth_sessions SET expira_en = now() - interval '1 minute'");
  const res = await request(app).post('/auth/refresh').send({ refreshToken: u.refreshToken });
  assert.equal(res.status, 401);
});

test('logout: invalida el refresh token', async () => {
  const u = await registerUser();
  const out = await request(app).post('/auth/logout').send({ refreshToken: u.refreshToken });
  assert.equal(out.status, 204);
  const res = await request(app).post('/auth/refresh').send({ refreshToken: u.refreshToken });
  assert.equal(res.status, 401);
});

test('users/me: lee y actualiza solo campos permitidos', async () => {
  const u = await registerUser();
  assert.equal((await request(app).get('/users/me')).status, 401);

  const me = await request(app).get('/users/me').set(bearer(u.accessToken));
  assert.equal(me.body.id, u.user.id);

  const upd = await request(app).patch('/users/me').set(bearer(u.accessToken))
    .send({ telefono: '+54 11 5555-5555', zona_horaria: 'America/Mexico_City' });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.zona_horaria, 'America/Mexico_City');

  const rol = await request(app).patch('/users/me').set(bearer(u.accessToken)).send({ rol: 'admin' });
  assert.equal(rol.status, 400);
});

test('accessibility-profile: PUT valida y persiste', async () => {
  const u = await registerUser();
  const body = { nivel_soporte: 'asistido', escala_fuente: 1.25, nivel_contraste: 'alto', densidad: 'amplia', ajuste_manual: true };
  const put = await request(app).put('/accessibility-profile').set(bearer(u.accessToken)).send(body);
  assert.equal(put.status, 200);
  assert.equal(put.body.escala_fuente, 1.25);

  const get = await request(app).get('/accessibility-profile').set(bearer(u.accessToken));
  assert.equal(get.body.nivel_soporte, 'asistido');
  assert.equal(get.body.densidad, 'amplia');

  const bad = await request(app).put('/accessibility-profile').set(bearer(u.accessToken))
    .send({ ...body, nivel_soporte: 'ultra' });
  assert.equal(bad.status, 400);
});

test('accessibility-profile: vocabulario cerrado de contraste y densidad (Fase 8)', async () => {
  const u = await registerUser();
  const base = { nivel_soporte: 'maximo', escala_fuente: 1.5, nivel_contraste: 'alto', densidad: 'amplia', ajuste_manual: false };
  const put = (b) => request(app).put('/accessibility-profile').set(bearer(u.accessToken)).send(b);
  assert.equal((await put(base)).status, 200);
  for (const malo of [{ nivel_contraste: 'altisimo' }, { nivel_contraste: '' }, { densidad: 'baja' }, { densidad: 'compacta' }]) {
    assert.equal((await put({ ...base, ...malo })).status, 400, JSON.stringify(malo));
  }
  // el perfil por defecto al registrarse ya usa el vocabulario: normal / normal
  const nuevo = await registerUser();
  const perfil = await request(app).get('/accessibility-profile').set(bearer(nuevo.accessToken));
  assert.deepEqual([perfil.body.nivel_soporte, perfil.body.nivel_contraste, perfil.body.densidad], ['estandar', 'normal', 'normal']);
});
