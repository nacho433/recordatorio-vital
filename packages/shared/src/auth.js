// Autenticación compartida: cada servicio reverifica el JWT emitido por auth.
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { unauthorized, forbidden } = require('./errors');

const JWT_ALGORITHM = 'HS256';
const JWT_ISSUER = 'rv-auth';

// Tokens de ALCANCE LIMITADO (Fase 6R.4a): llevan el claim `alcance` y solo
// valen donde una ruta lo acepta explícitamente (lista blanca). Por defecto se
// RECHAZAN en todos lados: un token de caídas no sirve para leer ni para nada más.
const ALCANCE_CAIDAS = 'caidas';

function getSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET no configurado');
  return secret;
}

class AlcanceNoPermitido extends Error {}

// alcances: los que acepta quien llama (por defecto, ninguno)
function verifyAccessToken(token, { alcances = [] } = {}) {
  const claims = jwt.verify(token, getSecret(), { algorithms: [JWT_ALGORITHM], issuer: JWT_ISSUER });
  if (claims.alcance !== undefined && !alcances.includes(claims.alcance)) throw new AlcanceNoPermitido();
  return claims;
}

// Deja en req.user = { id, rol, alcance? }. Un token de alcance limitado fuera de
// su lista blanca: 403 (está autenticado, pero no sirve para esto).
function authWith({ alcances = [] } = {}) {
  return (req, res, next) => {
    const [scheme, token] = (req.headers.authorization || '').split(' ');
    if (scheme !== 'Bearer' || !token) return next(unauthorized());
    try {
      const claims = verifyAccessToken(token, { alcances });
      req.user = { id: claims.sub, rol: claims.rol, ...(claims.alcance && { alcance: claims.alcance }) };
      next();
    } catch (err) {
      if (err instanceof AlcanceNoPermitido) return next(forbidden('Este token no sirve para esta operación'));
      next(unauthorized('Token inválido o vencido'));
    }
  };
}

const requireAuth = authWith();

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

module.exports = {
  JWT_ALGORITHM, JWT_ISSUER, ALCANCE_CAIDAS, verifyAccessToken, requireAuth, authWith, requireRole, requireInternal,
};
