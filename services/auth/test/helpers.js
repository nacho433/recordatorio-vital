// Entorno de test: se fija antes de cargar la app
process.env.JWT_SECRET = 'secreto-de-test';
process.env.INTERNAL_TOKEN = 'token-interno-test';
process.env.BCRYPT_ROUNDS = '4';

const path = require('node:path');
const request = require('supertest');
const { setupTestDb, truncate } = require('@rv/shared/testing/db');
const { getPool, closePool } = require('@rv/shared');
const { createApp } = require('../src/app');

const app = createApp();

async function setup() {
  await setupTestDb([{ schema: 'auth', dir: path.join(__dirname, '..', 'migrations') }]);
}

async function reset() {
  await truncate(getPool(), ['auth.auth_sessions', 'auth.accessibility_profiles', 'auth.caregiver_relationships', 'auth.users']);
}

let n = 0;
async function registerUser(overrides = {}) {
  n += 1;
  const body = {
    nombre_completo: `Persona ${n}`,
    email: `persona${n}_${Date.now()}@test.com`,
    password: 'clave-segura-1',
    rol: 'adulto_mayor',
    ...overrides,
  };
  const res = await request(app).post('/auth/register').send(body);
  if (res.status !== 201) throw new Error(`register falló: ${res.status} ${JSON.stringify(res.body)}`);
  return { ...res.body, password: body.password };
}

const bearer = (token) => ({ Authorization: `Bearer ${token}` });
const internal = { 'X-Internal-Token': process.env.INTERNAL_TOKEN };

module.exports = { app, setup, reset, closePool, registerUser, bearer, internal };
