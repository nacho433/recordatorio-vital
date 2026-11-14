// Entorno de test de reminders: base real, bus y auth falsos, reloj controlable
process.env.JWT_SECRET = 'secreto-de-test';
process.env.INTERNAL_TOKEN = 'token-interno-test';

const path = require('node:path');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { setupTestDb, truncate } = require('@rv/shared/testing/db');
const { getPool, closePool, JWT_ISSUER, AppError } = require('@rv/shared');
const { createApp, createServices } = require('../src/app');
const { createJobs } = require('../src/jobs');

const silent = { error() {} };

function createContext() {
  const clock = { current: new Date('2026-10-10T10:00:00Z') };
  const now = () => new Date(clock.current);
  const events = [];
  const bus = { publish: async (type, payload) => { events.push({ type, payload }); } };
  const zonas = new Map();
  const auth = { down: false };
  const authClient = {
    async getUser(id) {
      if (auth.down) throw new AppError('SERVICE_UNAVAILABLE', 'caído', 503);
      return { id, rol: 'adulto_mayor', zona_horaria: zonas.get(id) || 'America/Argentina/Buenos_Aires', cuidadores: [] };
    },
  };
  const services = createServices({ bus, authClient, now, logger: silent });
  const app = createApp(services);
  const jobs = createJobs({ generation: services.generation, publisher: services.publisher, now, omissionMinutes: 60, logger: silent });
  return { app, services, jobs, clock, events, zonas, auth };
}

async function setup() {
  await setupTestDb([{ schema: 'reminders', dir: path.join(__dirname, '..', 'migrations') }]);
}

async function reset() {
  await truncate(getPool(), [
    'reminders.reminder_instances', 'reminders.medication_schedules', 'reminders.medications', 'reminders.appointments',
    'reminders.controles_presion',
  ]);
}

function newUser(rol = 'adulto_mayor') {
  const id = crypto.randomUUID();
  const token = jwt.sign({ rol }, process.env.JWT_SECRET, { issuer: JWT_ISSUER, subject: id, expiresIn: '5m' });
  return { id, headers: { Authorization: `Bearer ${token}` } };
}

async function instancesOf(userId) {
  const { rows } = await getPool().query(
    `SELECT id, tipo_origen, origen_id, programado_para, estado, confirmado_en, canal_confirmacion
       FROM reminders.reminder_instances WHERE user_id = $1 ORDER BY programado_para`,
    [userId],
  );
  return rows;
}

module.exports = { createContext, setup, reset, closePool, newUser, instancesOf };
