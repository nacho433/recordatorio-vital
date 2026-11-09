// Token de caídas (Fase 6R.4a): JWT de alcance limitado para avisar una caída
// del reloj con la app cerrada. Auth lo emite solo para el adulto mayor, con un
// token normal; el token de caídas no sirve para nada más en auth.
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { app, setup, reset, closePool, registerUser, bearer } = require('./helpers');

before(setup);
beforeEach(reset);
after(closePool);

const pedir = (token) => request(app).post('/auth/token-caidas').set(bearer(token));

test('el adulto mayor recibe un token de alcance "caidas" que vence a los 7 días', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor' });
  const r = await pedir(adulto.accessToken);
  assert.equal(r.status, 201);
  const claims = jwt.verify(r.body.token, process.env.JWT_SECRET, { issuer: 'rv-auth' });
  assert.equal(claims.sub, adulto.user.id);
  assert.equal(claims.rol, 'adulto_mayor');
  assert.equal(claims.alcance, 'caidas');
  const dias = (claims.exp - claims.iat) / 86400;
  assert.equal(dias, 7);
  assert.equal(r.body.vence_en, new Date(claims.exp * 1000).toISOString());
});

test('un cuidador no puede pedirlo', async () => {
  const cuidador = await registerUser({ rol: 'cuidador' });
  assert.equal((await pedir(cuidador.accessToken)).status, 403);
});

test('sin token, 401', async () => {
  assert.equal((await request(app).post('/auth/token-caidas')).status, 401);
});

test('el token de caídas no sirve en auth: ni para pedir otro, ni para leer el perfil', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor' });
  const { token } = (await pedir(adulto.accessToken)).body;
  assert.equal((await pedir(token)).status, 403); // no se renueva solo: hace falta la sesión normal
  assert.equal((await request(app).get('/users/me').set(bearer(token))).status, 403);
  assert.equal((await request(app).get('/accessibility-profile').set(bearer(token))).status, 403);
  assert.equal((await request(app).get('/relationships').set(bearer(token))).status, 403);
});
