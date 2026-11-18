// Tiempo real: servidor Socket.IO real en un puerto efímero, clientes reales,
// bus y decisión de acceso simulados.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const { io: conectar } = require('socket.io-client');

process.env.JWT_SECRET = 'secreto-de-test';
const { EVENTS, JWT_ISSUER } = require('@rv/shared');
const { createRealtime } = require('../src/realtime');

const ADULTO = crypto.randomUUID();
const OTRO_ADULTO = crypto.randomUUID();
const CUIDADOR = crypto.randomUUID();
const AJENO = crypto.randomUUID();
const LECTOR = crypto.randomUUID(); // vínculo de lectura, SIN el permiso de ubicación (Fase 6U)

// Vínculos vigentes (mutable para simular una revocación)
const permitidos = new Set([`${CUIDADOR}:${ADULTO}`, `${LECTOR}:${ADULTO}`]);
// Permiso de ubicación (Fase 6U.3): CUIDADOR lo tiene, LECTOR no
const conUbicacion = new Set([`${CUIDADOR}:${ADULTO}`]);
const accessService = {
  isAllowed: async (actor, target, need) => actor === target
    || (need === 'ubicacion' ? conUbicacion : permitidos).has(`${actor}:${target}`),
};

let handler;
const bus = { subscribe: async (group, types, h) => { handler = h; } };

let server;
let url;
const clientes = [];

before(async () => {
  server = http.createServer();
  const io = new Server(server);
  await createRealtime({ io, bus, accessService, revalidarCadaMs: 100, logger: {} }).iniciar();
  await new Promise((r) => server.listen(0, r));
  url = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  clientes.forEach((c) => c.close());
  await new Promise((r) => server.close(r));
});

const token = (sub, rol = 'cuidador') => jwt.sign({ rol }, process.env.JWT_SECRET, { issuer: JWT_ISSUER, subject: sub, expiresIn: '5m' });

function cliente(auth) {
  const c = conectar(url, { auth, transports: ['websocket'], reconnection: false });
  clientes.push(c);
  return c;
}

const conectado = (c) => new Promise((resolve, reject) => {
  c.on('connect', resolve);
  c.on('connect_error', reject);
});
const suscribir = (c, adultoId) => new Promise((r) => c.emit('suscribir', { adultoId }, r));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

function recibidos(c) {
  const lista = [];
  c.on('evento', (e) => lista.push(e));
  return lista;
}

const env = (type, payload) => ({ id: crypto.randomUUID(), type, occurredAt: new Date().toISOString(), source: 'test', payload });

test('sin token o con token inválido no se conecta', async () => {
  await assert.rejects(conectado(cliente({})), /UNAUTHORIZED/);
  await assert.rejects(conectado(cliente({ token: 'basura' })), /UNAUTHORIZED/);
});

test('el token de caídas (6R.4a) no sirve para conectarse al tiempo real', async () => {
  const deCaidas = jwt.sign({ rol: 'adulto_mayor', alcance: 'caidas' }, process.env.JWT_SECRET, { issuer: JWT_ISSUER, subject: crypto.randomUUID(), expiresIn: '7d' });
  await assert.rejects(conectado(cliente({ token: deCaidas })), /UNAUTHORIZED/);
});

test('el cuidador recibe los eventos de la persona que acompaña, con datos mínimos', async () => {
  const c = cliente({ token: token(CUIDADOR) });
  await conectado(c);
  assert.deepEqual(await suscribir(c, ADULTO), { ok: true });
  const eventos = recibidos(c);

  await handler(env(EVENTS.TOMA_CONFIRMADA, {
    instance_id: 'i1', user_id: ADULTO, medication_id: 'm1', programado_para: '2026-10-10T11:00:00Z',
    confirmado_en: '2026-10-10T11:02:00Z', canal: 'toque', estado_anterior: 'pendiente',
  }));
  await esperar(50);
  assert.equal(eventos.length, 1);
  assert.equal(eventos[0].tipo, EVENTS.TOMA_CONFIRMADA);
  assert.equal(eventos[0].adulto_id, ADULTO);
  assert.equal(eventos[0].canal, 'toque');
  assert.equal(eventos[0].medication_id, undefined); // datos mínimos
});

test('ubicación lista (6U.3): solo a quien tiene el permiso de ubicación, nunca a un lector, y solo con identificadores', async () => {
  const conPermiso = cliente({ token: token(CUIDADOR) });
  const lector = cliente({ token: token(LECTOR) });
  await Promise.all([conectado(conPermiso), conectado(lector)]);
  await suscribir(conPermiso, ADULTO);
  assert.deepEqual(await suscribir(lector, ADULTO), { ok: true }); // está en la sala de la persona
  const eventos = recibidos(conPermiso);
  const delLector = recibidos(lector);

  await handler(env(EVENTS.UBICACION_LISTA, { user_id: ADULTO, pedido_id: 'p1', lat: -34.6, lon: -58.4 }));
  await esperar(80);
  assert.equal(eventos.length, 1);
  assert.equal(eventos[0].tipo, EVENTS.UBICACION_LISTA);
  assert.equal(eventos[0].pedido_id, 'p1');
  // aunque el payload trajera coordenadas por error, nunca se reenvían
  assert.equal(JSON.stringify(eventos[0]).includes('-34.6'), false);
  // el lector no recibe ni el metadato
  assert.equal(delLector.length, 0);

  // el lector sí recibe los demás eventos de la persona
  await handler(env(EVENTS.CAIDA_DETECTADA, { user_id: ADULTO }));
  await esperar(50);
  assert.equal(delLector.length, 1);

  // si el permiso se revoca, deja de recibirlo al instante
  conUbicacion.delete(`${CUIDADOR}:${ADULTO}`);
  try {
    await handler(env(EVENTS.UBICACION_LISTA, { user_id: ADULTO, pedido_id: 'p2' }));
    await esperar(50);
    assert.equal(eventos.filter((e) => e.tipo === EVENTS.UBICACION_LISTA).length, 1);
  } finally {
    conUbicacion.add(`${CUIDADOR}:${ADULTO}`);
  }
});

test('no recibe eventos de personas que no acompaña', async () => {
  const c = cliente({ token: token(CUIDADOR) });
  await conectado(c);
  await suscribir(c, ADULTO);
  const eventos = recibidos(c);
  await handler(env(EVENTS.TOMA_OMITIDA, { instance_id: 'i9', user_id: OTRO_ADULTO, programado_para: '2026-10-10T11:00:00Z' }));
  await esperar(50);
  assert.equal(eventos.length, 0);
});

test('sin vínculo, la suscripción se rechaza y no llega nada', async () => {
  const c = cliente({ token: token(AJENO) });
  await conectado(c);
  assert.deepEqual(await suscribir(c, ADULTO), { ok: false, error: 'FORBIDDEN' });
  assert.deepEqual(await suscribir(c, 'no-es-uuid'), { ok: false, error: 'VALIDATION_ERROR' });
  const eventos = recibidos(c);
  await handler(env(EVENTS.CAIDA_DETECTADA, { user_id: ADULTO }));
  await esperar(50);
  assert.equal(eventos.length, 0);
});

test('notifications.enviada llega solo a su destinatario', async () => {
  const destinatario = cliente({ token: token(CUIDADOR) });
  const otro = cliente({ token: token(AJENO) });
  await Promise.all([conectado(destinatario), conectado(otro)]);
  const a = recibidos(destinatario);
  const b = recibidos(otro);
  await handler(env(EVENTS.NOTIFICACION_ENVIADA, {
    id: 'n1', destinatario_id: CUIDADOR, condicion: 'toma_omitida', estado_entrega: 'enviado', reminder_instance_id: 'i1',
  }));
  await esperar(50);
  assert.equal(a.length, 1);
  assert.deepEqual(Object.keys(a[0]).sort(), ['condicion', 'estado_entrega', 'notification_id', 'ocurrido_en', 'tipo']);
  assert.equal(b.length, 0);
});

test('si se revoca el vínculo, deja de recibir eventos y se le avisa', async () => {
  const c = cliente({ token: token(CUIDADOR) });
  await conectado(c);
  await suscribir(c, ADULTO);
  const eventos = recibidos(c);
  const revocado = new Promise((r) => c.on('acceso_revocado', r));

  permitidos.delete(`${CUIDADOR}:${ADULTO}`);
  assert.deepEqual(await revocado, { adulto_id: ADULTO });
  await handler(env(EVENTS.CAIDA_DETECTADA, { user_id: ADULTO }));
  await esperar(50);
  assert.equal(eventos.length, 0);
  permitidos.add(`${CUIDADOR}:${ADULTO}`);
});
