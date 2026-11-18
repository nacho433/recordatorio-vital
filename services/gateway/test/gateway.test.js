// El gateway se prueba aislado: auth y reminders se reemplazan por servidores
// falsos locales. Redis real (compose) en una base lógica dedicada (15).
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { Redis } = require('ioredis');

process.env.JWT_SECRET = 'secreto-de-test';
const INTERNAL_TOKEN = 'token-interno-test';

const { JWT_ISSUER } = require('@rv/shared');
const { createApp } = require('../src/app');

const redis = new Redis(process.env.TEST_REDIS_URL || 'redis://localhost:6380/15');
const servers = [];
let app;

// Matriz de acceso que "decide" el auth falso
const ADULTO = crypto.randomUUID();
const LECTOR = crypto.randomUUID();
const GESTOR = crypto.randomUUID();
const AJENO = crypto.randomUUID();
const UBICADOR = crypto.randomUUID(); // lector con el permiso de ubicación (Fase 6U)
const matrix = {
  [`${LECTOR}:${ADULTO}:lectura`]: true,
  [`${GESTOR}:${ADULTO}:lectura`]: true,
  [`${GESTOR}:${ADULTO}:gestion_completa`]: true,
  [`${UBICADOR}:${ADULTO}:lectura`]: true,
  [`${UBICADOR}:${ADULTO}:ubicacion`]: true,
};
let accessCalls = 0;
let authDown = false;

function listen(app) {
  return new Promise((resolve) => {
    const srv = app.listen(0, () => resolve(`http://127.0.0.1:${srv.address().port}`));
    servers.push(srv);
  });
}

// Servidor falso que devuelve lo que recibió
function echoApp(name, extra) {
  const a = express();
  if (extra) extra(a);
  a.use(express.json());
  a.all('*', (req, res) => res.json({
    service: name,
    method: req.method,
    url: req.originalUrl,
    authorization: req.headers.authorization ?? null,
    internalToken: req.headers['x-internal-token'] ?? null,
    body: req.body,
  }));
  return a;
}

const sign = (sub, rol = 'cuidador') => jwt.sign({ rol }, process.env.JWT_SECRET, { issuer: JWT_ISSUER, subject: sub, expiresIn: '5m' });
const as = (sub, rol) => ({ Authorization: `Bearer ${sign(sub, rol)}` });

before(async () => {
  const authUrl = await listen(echoApp('auth', (a) => {
    a.get('/internal/access', (req, res) => {
      if (authDown) return res.status(500).end();
      if (req.headers['x-internal-token'] !== INTERNAL_TOKEN) return res.status(403).end();
      accessCalls += 1;
      const { actor, target, need } = req.query;
      res.json({ allowed: matrix[`${actor}:${target}:${need}`] === true });
    });
  }));
  const remindersUrl = await listen(echoApp('reminders'));
  app = createApp({
    redis,
    config: {
      internalToken: INTERNAL_TOKEN,
      // notifications apunta a un puerto cerrado: simula servicio caído
      targets: { auth: authUrl, reminders: remindersUrl, notifications: 'http://127.0.0.1:1', reports: remindersUrl, voice: remindersUrl, health: remindersUrl },
      accessCacheTtlS: 30,
      corsOrigins: ['http://panel.test'],
      loginRateLimit: { max: 3, windowS: 60 },
    },
  });
});

beforeEach(async () => {
  await redis.flushdb();
  accessCalls = 0;
  authDown = false;
});

after(async () => {
  await redis.flushdb();
  await redis.quit();
  for (const s of servers) s.close();
});

test('health responde sin autenticación', async () => {
  const res = await request(app).get('/health');
  assert.deepEqual(res.body, { service: 'gateway', status: 'ok' });
});

test('rutas públicas de auth pasan sin JWT y el body llega intacto', async () => {
  const res = await request(app).post('/auth/login').send({ email: 'a@b.com', password: 'x' });
  assert.equal(res.status, 200);
  assert.equal(res.body.service, 'auth');
  assert.equal(res.body.url, '/auth/login');
  assert.deepEqual(res.body.body, { email: 'a@b.com', password: 'x' });
});

test('rutas protegidas exigen JWT válido', async () => {
  assert.equal((await request(app).get('/users/me')).status, 401);
  assert.equal((await request(app).get('/users/me').set({ Authorization: 'Bearer basura' })).status, 401);
  const ok = await request(app).get('/users/me').set(as(ADULTO, 'adulto_mayor'));
  assert.equal(ok.body.service, 'auth');
  // el JWT se reenvía para que el servicio lo reverifique
  assert.match(ok.body.authorization, /^Bearer /);
});

test('ruteo por prefijo conserva la ruta completa', async () => {
  const res = await request(app).get(`/reminders/users/${ADULTO}/feed?from=2026-10-01`).set(as(ADULTO, 'adulto_mayor'));
  assert.equal(res.body.service, 'reminders');
  assert.equal(res.body.url, `/reminders/users/${ADULTO}/feed?from=2026-10-01`);
  assert.equal((await request(app).get('/desconocido').set(as(ADULTO))).status, 404);
});

test('rutas internas bloqueadas y el header interno del cliente se descarta', async () => {
  const h = { ...as(ADULTO), 'X-Internal-Token': INTERNAL_TOKEN };
  assert.equal((await request(app).get('/internal/access').set(h)).status, 404);
  assert.equal((await request(app).get('/auth/internal/x').set(h)).status, 404);
  assert.equal((await request(app).get('/auth/%2e%2e/internal/access').set(h)).status, 404);
  const res = await request(app).get('/users/me').set(h);
  assert.equal(res.body.internalToken, null);
});

test('control de acceso: el adulto accede a lo suyo sin consultar a auth', async () => {
  const res = await request(app).post(`/reminders/users/${ADULTO}/medications`).set(as(ADULTO, 'adulto_mayor')).send({});
  assert.equal(res.status, 200);
  assert.equal(accessCalls, 0);
});

test('control de acceso: matriz de cuidadores', async () => {
  const url = `/reminders/users/${ADULTO}/medications`;
  // lector: lee, no escribe
  assert.equal((await request(app).get(url).set(as(LECTOR))).status, 200);
  assert.equal((await request(app).post(url).set(as(LECTOR)).send({})).status, 403);
  // gestor: lee y escribe
  assert.equal((await request(app).get(url).set(as(GESTOR))).status, 200);
  assert.equal((await request(app).delete(url).set(as(GESTOR))).status, 200);
  // sin vínculo: nada
  const res = await request(app).get(url).set(as(AJENO));
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'FORBIDDEN');
});

test('control de acceso: userId inválido devuelve 400', async () => {
  const res = await request(app).get('/reminders/users/no-es-uuid/feed').set(as(LECTOR));
  assert.equal(res.status, 400);
});

test('cache de acceso: la segunda consulta no llama a auth', async () => {
  const url = `/reminders/users/${ADULTO}/feed`;
  await request(app).get(url).set(as(LECTOR));
  await request(app).get(url).set(as(LECTOR));
  assert.equal(accessCalls, 1);
  assert.equal(await redis.ttl(`rv:access:${LECTOR}:${ADULTO}:lectura`) > 0, true);
});

test('si auth no responde, se deniega (falla cerrado)', async () => {
  authDown = true;
  const res = await request(app).get(`/reminders/users/${ADULTO}/feed`).set(as(LECTOR));
  assert.equal(res.status, 503);
});

test('servicio destino caído devuelve 502 con formato uniforme', async () => {
  const res = await request(app).get('/notifications/device-tokens').set(as(ADULTO));
  assert.equal(res.status, 502);
  assert.equal(res.body.error.code, 'BAD_GATEWAY');
});

test('rate limit en login: 429 al superar el máximo', async () => {
  for (let i = 0; i < 3; i++) {
    assert.equal((await request(app).post('/auth/login').send({})).status, 200);
  }
  const res = await request(app).post('/auth/login').send({});
  assert.equal(res.status, 429);
  assert.equal(res.body.error.code, 'RATE_LIMITED');
});

test('CORS: solo los orígenes permitidos reciben encabezados, con preflight', async () => {
  const pre = await request(app).options('/users/me').set('Origin', 'http://panel.test')
    .set('Access-Control-Request-Method', 'GET');
  assert.equal(pre.status, 204);
  assert.equal(pre.headers['access-control-allow-origin'], 'http://panel.test');
  assert.match(pre.headers['access-control-allow-headers'], /Authorization/);

  const ajeno = await request(app).get('/health').set('Origin', 'http://malicioso.test');
  assert.equal(ajeno.headers['access-control-allow-origin'], undefined);
});

test('reports: se rutea y aplica el mismo control de acceso (lectura)', async () => {
  const url = `/reports/users/${ADULTO}/adherencia?dias=7`;
  assert.equal((await request(app).get(url).set(as(LECTOR))).status, 200);
  assert.equal((await request(app).get(url).set(as(AJENO))).status, 403);
  const res = await request(app).get(url).set(as(ADULTO, 'adulto_mayor'));
  assert.equal(res.body.url, url);
});

test('voice: se rutea; el resumen de otra persona exige vínculo', async () => {
  const resumen = `/voice/users/${ADULTO}/resumen`;
  assert.equal((await request(app).get(resumen).set(as(LECTOR))).status, 200);
  assert.equal((await request(app).get(resumen).set(as(AJENO))).status, 403);
  const propio = await request(app).post('/voice/interactions').set(as(ADULTO, 'adulto_mayor')).send({ intencion: 'confirmar' });
  assert.equal(propio.body.url, '/voice/interactions');
});

// --- Fase 6U.1: ubicación del teléfono ----------------------------------------

test('ubicación: exige su permiso propio, sea cual sea el método; no alcanza con lectura ni con gestion_completa', async () => {
  const base = `/salud/users/${ADULTO}/ubicacion`;
  for (const url of [base, `${base}/pedidos`]) {
    assert.equal((await request(app).get(url).set(as(LECTOR))).status, 403);
    assert.equal((await request(app).post(url).set(as(GESTOR)).send({})).status, 403);
    assert.equal((await request(app).get(url).set(as(UBICADOR))).status, 200);
    // pedir la ubicación (POST) alcanza con el permiso de ubicación, aunque el vínculo sea de lectura
    assert.equal((await request(app).post(url).set(as(UBICADOR)).send({})).status, 200);
  }
  // la propia persona, siempre
  assert.equal((await request(app).get(base).set(as(ADULTO, 'adulto_mayor'))).status, 200);
  // una ruta parecida no se confunde: sigue la regla general
  assert.equal((await request(app).get(`/salud/users/${ADULTO}/ubicaciones`).set(as(LECTOR))).status, 200);
});

test('ubicación: el permiso no se cachea, revocarlo vale al instante', async () => {
  const url = `/salud/users/${ADULTO}/ubicacion`;
  const clave = `${UBICADOR}:${ADULTO}:ubicacion`;
  assert.equal((await request(app).get(url).set(as(UBICADOR))).status, 200);
  assert.equal(accessCalls, 1);
  matrix[clave] = false; // la persona lo revoca en auth
  try {
    assert.equal((await request(app).get(url).set(as(UBICADOR))).status, 403);
    assert.equal(accessCalls, 2);
    assert.equal(await redis.exists(`rv:access:${clave}`), 0);
  } finally {
    matrix[clave] = true;
  }
});

test('salud: lectura con vínculo; resolver una caída exige gestion_completa', async () => {
  const lecturas = `/salud/users/${ADULTO}/lecturas`;
  assert.equal((await request(app).get(lecturas).set(as(LECTOR))).status, 200);
  assert.equal((await request(app).get(lecturas).set(as(AJENO))).status, 403);
  const resolver = `/salud/users/${ADULTO}/caidas/${crypto.randomUUID()}/resolver`;
  assert.equal((await request(app).post(resolver).set(as(LECTOR))).status, 403);
  assert.equal((await request(app).post(resolver).set(as(GESTOR))).status, 200);
  const propia = await request(app).post('/salud/caidas').set(as(ADULTO, 'adulto_mayor')).send({ detectado_en: new Date().toISOString() });
  assert.equal(propia.body.url, '/salud/caidas');
  assert.equal((await request(app).post('/salud/caidas')).status, 401);
});

test('accessibility-profile: ver el de otra persona exige vínculo; cambiarlo, gestion_completa', async () => {
  const perfil = `/accessibility-profile/users/${ADULTO}`;
  assert.equal((await request(app).get(perfil).set(as(LECTOR))).status, 200);
  assert.equal((await request(app).get(perfil).set(as(AJENO))).status, 403);
  const maximo = { nivel_soporte: 'maximo', escala_fuente: 1.5, nivel_contraste: 'alto', densidad: 'amplia', ajuste_manual: true };
  assert.equal((await request(app).put(perfil).set(as(LECTOR)).send(maximo)).status, 403);
  assert.equal((await request(app).put(perfil).set(as(GESTOR)).send(maximo)).status, 200);
  assert.equal((await request(app).get('/accessibility-profile/users/no-es-uuid').set(as(LECTOR))).status, 400);
  // el perfil propio no pasa por el control de vínculo
  const propio = await request(app).get('/accessibility-profile').set(as(ADULTO, 'adulto_mayor'));
  assert.equal(propio.body.url, '/accessibility-profile');
});

// --- Token de caídas (Fase 6R.4a): COMPUERTA de alcance en el gateway ----------
// Lista blanca: SOLO POST /salud/caidas. Se prueba un pedido por cada prefijo que
// el gateway enruta, con los dos métodos, incluidas las lecturas de salud.
const tokenCaidas = (sub) => ({
  Authorization: `Bearer ${jwt.sign({ rol: 'adulto_mayor', alcance: 'caidas' }, process.env.JWT_SECRET, { issuer: JWT_ISSUER, subject: sub, expiresIn: '7d' })}`,
});

test('token de caídas: pasa solo en POST /salud/caidas', async () => {
  const r = await request(app).post('/salud/caidas').set(tokenCaidas(ADULTO)).send({ detectado_en: new Date().toISOString(), origen: 'automatico' });
  assert.equal(r.status, 200); // el eco del servicio
  assert.equal(r.body.url, '/salud/caidas');
});

test('token de caídas: rechazado (403) en todo lo demás, incluidas las lecturas', async () => {
  const otras = [
    ['get', `/salud/users/${ADULTO}/lecturas`], ['post', '/salud/lecturas'], ['get', `/salud/users/${ADULTO}/caidas`],
    ['post', `/salud/users/${ADULTO}/caidas/${crypto.randomUUID()}/resolver`], ['get', `/salud/users/${ADULTO}/alertas`],
    ['get', '/salud/caidas'], // la misma ruta con otro método
    ['post', '/auth/token-caidas'], ['get', '/users/me'], ['get', '/relationships'], ['get', '/accessibility-profile'],
    ['get', `/reminders/users/${ADULTO}/feed`], ['post', `/reminders/users/${ADULTO}/medications`],
    ['get', `/notifications/users/${ADULTO}/log`], ['get', `/reports/users/${ADULTO}/adherencia`],
    ['post', '/voice/asistente'], ['post', '/voice/interactions'],
  ];
  for (const [metodo, url] of otras) {
    const r = await request(app)[metodo](url).set(tokenCaidas(ADULTO)).send({});
    assert.equal(r.status, 403, `${metodo.toUpperCase()} ${url} respondió ${r.status} con el token de caídas`);
  }
});

test('token de caídas: variantes de la ruta permitida no entran por la lista blanca', async () => {
  for (const url of ['/salud/caidas/', '/SALUD/caidas', '/salud/caidas/x']) {
    const r = await request(app).post(url).set(tokenCaidas(ADULTO)).send({});
    assert.equal(r.status, 403, `POST ${url} respondió ${r.status}`);
  }
});

test('el token normal sigue funcionando en POST /salud/caidas (botón de ayuda)', async () => {
  const r = await request(app).post('/salud/caidas').set(as(ADULTO, 'adulto_mayor')).send({ detectado_en: new Date().toISOString() });
  assert.equal(r.body.url, '/salud/caidas');
});
