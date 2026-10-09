// Autenticación compartida: cada servicio reverifica el JWT emitido por auth.
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { unauthorized, forbidden } = require('./errors');

const JWT_ALGORITHM = 'HS256';
const JWT_ISSUER = 'rv-auth';

function getSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET no configurado');
  return secret;
}

function verifyAccessToken(token) {
  return jwt.verify(token, getSecret(), { algorithms: [JWT_ALGORITHM], issuer: JWT_ISSUER });
}

// Deja en req.user = { id, rol }
function requireAuth(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) return next(unauthorized());
  try {
    const claims = verifyAccessToken(token);
    req.user = { id: claims.sub, rol: claims.rol };
    next();
  } catch {
    next(unauthorized('Token inválido o vencido'));
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.rol)) return next(forbidden());
    next();
  };
}

// Endpoints internos (servicio a servicio): header X-Internal-Token
function requireInternal(req, res, next) {
  const expected = process.env.INTERNAL_TOKEN;
  const got = req.headers['x-internal-token'];
  if (!expected || typeof got !== 'string') return next(forbidden());
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return next(forbidden());
  next();
}

module.exports = { JWT_ALGORITHM, JWT_ISSUER, verifyAccessToken, requireAuth, requireRole, requireInternal };
