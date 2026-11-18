// Entorno de test: base real, Redis real (base lógica 14), auth falso y reloj controlable
process.env.JWT_SECRET = 'secreto-de-test';

const path = require('node:path');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { Redis } = require('ioredis');
const { setupTestDb } = require('@rv/shared/testing/db');
const { getPool, closePool, JWT_ISSUER, AppError } = require('@rv/shared');
const { createApp } = require('../src/app');
const { createEscalationService } = require('../src/services/escalationService');
const { createStubPushProvider } = require('../src/services/pushProvider');
const { createDelayQueue, createConfirmedStore } = require('../src/services/delayQueue');
const { createRulesService } = require('../src/services/rulesService');
const { createUbicacionService } = require('../src/services/ubicacionService');

const TEST_REDIS_URL = process.env.TEST_REDIS_URL_NOTIF || 'redis://localhost:6380/14';
const silent = { error() {}, info() {} };
// Conexión diferida: node --test también carga este archivo como test y no debe quedar abierta
let redisClient;
const redis = () => (redisClient ??= new Redis(TEST_REDIS_URL));

async function setup() {
  await setupTestDb([{ schema: 'notifications', dir: path.join(__dirname, '..', 'migrations') }]);
}

async function reset() {
  // Se conservan las reglas globales que siembra la migración
  await getPool().query(`TRUNCATE notifications.notification_log, notifications.device_tokens`);
  await getPool().query('DELETE FROM notifications.escalation_rules WHERE user_id IS NOT NULL');
  await redis().flushdb();
}

async function teardown() {
  if (redisClient) await redisClient.quit();
  await closePool();
}

function newUser(rol = 'adulto_mayor') {
  const id = crypto.randomUUID();
  const token = jwt.sign({ rol }, process.env.JWT_SECRET, { issuer: JWT_ISSUER, subject: id, expiresIn: '5m' });
  return { id, headers: { Authorization: `Bearer ${token}` } };
}

function createContext() {
  const clock = { current: new Date('2026-10-10T12:00:00Z') };
  const now = () => new Date(clock.current);
  const published = [];
  const bus = { publish: async (type, payload) => { published.push({ type, payload }); } };
  const users = new Map();
  const auth = { down: false };
  const authClient = {
    async getUser(id) {
      if (auth.down) throw new AppError('SERVICE_UNAVAILABLE', 'caído', 503);
      const u = users.get(id);
      if (!u) throw new AppError('NOT_FOUND', 'no existe', 404);
      return u;
    },
  };
  const sends = [];
  const stub = createStubPushProvider({ logger: silent });
  const datos = []; // pushes solo de datos (Fase 6U.3)
  const pushProvider = {
    send: async (msg) => { sends.push(msg); return stub.send(msg); },
    sendData: async (msg) => { datos.push(msg); return stub.sendData(msg); },
  };
  const escalation = createEscalationService({
    authClient, pushProvider, bus, now, logger: silent,
    delayQueue: createDelayQueue(redis()),
    confirmed: createConfirmedStore(redis()),
    ubicacion: createUbicacionService({ authClient, pushProvider, redis: redis(), logger: silent }),
  });
  const app = createApp({ rules: createRulesService({ authClient }) });
  return { app, escalation, clock, published, users, auth, sends, datos };
}

// Adulto mayor con cuidadores activos, registrado en el auth falso
function addAdult(ctx, { cuidadores = [] } = {}) {
  const adulto = newUser('adulto_mayor');
  ctx.users.set(adulto.id, {
    id: adulto.id,
    nombre_completo: 'Rosa Pérez',
    rol: 'adulto_mayor',
    zona_horaria: 'America/Argentina/Buenos_Aires',
    cuidadores: cuidadores.map((c) => ({ id: c.id, nivel_permiso: 'lectura', puede_ver_ubicacion: Boolean(c.puede_ver_ubicacion) })),
  });
  return adulto;
}

async function addToken(userId, token = `token-${crypto.randomUUID()}`) {
  await getPool().query(
    "INSERT INTO notifications.device_tokens (user_id, plataforma, push_token) VALUES ($1, 'android', $2)",
    [userId, token],
  );
}

async function logOf(userId) {
  const { rows } = await getPool().query(
    `SELECT reminder_instance_id, destinatario_id, canal, nivel_escalamiento, estado_entrega
       FROM notifications.notification_log WHERE destinatario_id = $1 ORDER BY nivel_escalamiento, enviado_en`,
    [userId],
  );
  return rows;
}

const envelope = (type, payload, occurredAt = '2026-10-10T12:00:00Z') =>
  ({ id: crypto.randomUUID(), type, occurredAt, source: 'test', payload });

module.exports = {
  setup, reset, teardown, newUser, createContext, addAdult, addToken, logOf, envelope, getPool, TEST_REDIS_URL, silent,
};
