// Registro, login y sesiones.
// Access token: JWT corto (15 min) que verifican el gateway y cada servicio.
// Refresh token: valor aleatorio opaco; en la base solo se guarda su hash SHA-256.
// Cada refresh consume la sesión y emite una nueva (rotación).
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const {
  AppError, unauthorized, conflict, withTransaction, PG_UNIQUE_VIOLATION, JWT_ALGORITHM, JWT_ISSUER, ALCANCE_CAIDAS, ROLES,
} = require('@rv/shared');
const users = require('../data/users');
const sessions = require('../data/sessions');
const profiles = require('../data/profiles');

const ACCESS_TTL = process.env.ACCESS_TOKEN_TTL || '15m';
const REFRESH_TTL_DAYS = Number(process.env.REFRESH_TOKEN_TTL_DAYS || 30);
const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS || 10);

// Hash ficticio para que el login tarde lo mismo exista o no el email
const DUMMY_HASH = bcrypt.hashSync('contraseña-ficticia', BCRYPT_ROUNDS);

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

function signAccessToken(user) {
  return jwt.sign({ rol: user.rol }, process.env.JWT_SECRET, {
    algorithm: JWT_ALGORITHM,
    issuer: JWT_ISSUER,
    subject: user.id,
    expiresIn: ACCESS_TTL,
  });
}

// Token de caídas (Fase 6R.4a): JWT de ALCANCE LIMITADO para que el teléfono
// avise una caída del reloj con la app cerrada (envío nativo, sin JavaScript).
// Solo sirve para POST /salud/caidas de esa persona: gateway y servicios lo
// rechazan en cualquier otra ruta (lista blanca). Vence a los 7 días y la app
// lo renueva en cada sincronización (también la periódica en segundo plano).
// Límite: la verificación es sin estado, así que no se revoca antes de vencer;
// al cerrar sesión, el teléfono lo borra.
const TOKEN_CAIDAS_DIAS = 7;

function signTokenCaidas(userId) {
  const token = jwt.sign({ rol: ROLES.ADULTO_MAYOR, alcance: ALCANCE_CAIDAS }, process.env.JWT_SECRET, {
    algorithm: JWT_ALGORITHM,
    issuer: JWT_ISSUER,
    subject: userId,
    expiresIn: `${TOKEN_CAIDAS_DIAS}d`,
  });
  const { exp } = jwt.decode(token);
  return { token, vence_en: new Date(exp * 1000).toISOString() };
}

async function issueTokens(client, user) {
  const refreshToken = crypto.randomBytes(32).toString('base64url');
  const expira_en = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 3600 * 1000);
  await sessions.insertSession(client, { user_id: user.id, token_hash: hashToken(refreshToken), expira_en });
  return { accessToken: signAccessToken(user), refreshToken, user };
}

async function register(data) {
  const password_hash = await bcrypt.hash(data.password, BCRYPT_ROUNDS);
  try {
    return await withTransaction(async (client) => {
      const user = await users.insertUser(client, { ...data, password_hash });
      await profiles.insertDefault(client, user.id);
      return issueTokens(client, user);
    });
  } catch (err) {
    if (err.code === PG_UNIQUE_VIOLATION) throw conflict('El email ya está registrado');
    throw err;
  }
}

async function login({ email, password }) {
  const found = await users.findByEmailWithHash(email);
  const ok = await bcrypt.compare(password, found ? found.password_hash : DUMMY_HASH);
  if (!found || !ok) throw new AppError('INVALID_CREDENTIALS', 'Email o contraseña incorrectos', 401);
  const { password_hash, ...user } = found;
  return withTransaction((client) => issueTokens(client, user));
}

async function refresh(refreshToken) {
  return withTransaction(async (client) => {
    const session = await sessions.consumeSession(client, hashToken(refreshToken));
    if (!session || session.expira_en <= new Date()) throw unauthorized('Sesión inválida o vencida');
    const user = await users.findById(session.user_id);
    if (!user) throw unauthorized('Sesión inválida o vencida');
    return issueTokens(client, user);
  });
}

async function logout(refreshToken) {
  await sessions.deleteSession(hashToken(refreshToken));
}

module.exports = { register, login, refresh, logout, signAccessToken, signTokenCaidas, TOKEN_CAIDAS_DIAS };
