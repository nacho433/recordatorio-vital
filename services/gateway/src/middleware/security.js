// Middlewares de seguridad y control de acceso del gateway
const { AppError, notFound, forbidden, requireAuth, authWith, ALCANCE_CAIDAS, asyncHandler } = require('@rv/shared');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Rutas que no requieren JWT
const PUBLIC_ROUTES = new Set(['POST /auth/register', 'POST /auth/login', 'POST /auth/refresh', 'POST /auth/logout']);

// El cliente nunca puede hacerse pasar por un servicio interno, y las rutas
// /internal (o con segmentos "..") no se exponen
function blockInternal(req, res, next) {
  delete req.headers['x-internal-token'];
  const path = req.path.toLowerCase();
  if (path.split('/').some((seg) => seg === '..' || seg === 'internal' || seg.includes('%2e'))) {
    return next(notFound('Ruta no encontrada'));
  }
  next();
}

// Lista blanca del token de caídas (Fase 6R.4a): SOLO registrar una caída. En
// cualquier otra ruta, incluidas las lecturas, ese token se rechaza (403). health
// lo vuelve a verificar por su cuenta.
const RUTAS_TOKEN_CAIDAS = new Set(['POST /salud/caidas']);
const authTokenCaidas = authWith({ alcances: [ALCANCE_CAIDAS] });

function authUnlessPublic(req, res, next) {
  const ruta = `${req.method} ${req.path}`;
  if (PUBLIC_ROUTES.has(ruta)) return next();
  if (RUTAS_TOKEN_CAIDAS.has(ruta)) return authTokenCaidas(req, res, next);
  return requireAuth(req, res, next);
}

// Rutas sobre datos de un usuario concreto: /(reminders|notifications|reports|voice|salud|accessibility-profile)/users/:userId/...
// Lectura (GET/HEAD) requiere permiso 'lectura'; el resto, 'gestion_completa'.
const TARGET_RE = /^\/(reminders|notifications|reports|voice|salud|accessibility-profile)\/users\/([^/]+)(?:\/|$)/;

// Fase 6U.1: la ubicación del teléfono (/salud/users/:id/ubicacion...) exige el
// permiso propio "Puede ver mi ubicación", sea cual sea el método. No alcanza con
// lectura ni con gestion_completa (docs/fase-6u-ubicacion.md, U2).
const UBICACION_RE = /^\/salud\/users\/[^/]+\/ubicacion(?:\/|$)/;

function necesitaPara(method, path) {
  if (UBICACION_RE.test(path)) return 'ubicacion';
  return method === 'GET' || method === 'HEAD' ? 'lectura' : 'gestion_completa';
}

function accessControl(accessService) {
  return asyncHandler(async (req, res, next) => {
    const m = TARGET_RE.exec(req.path);
    if (!m) return next();
    const target = m[2];
    if (!UUID_RE.test(target)) {
      throw new AppError('VALIDATION_ERROR', 'Identificador de usuario inválido', 400);
    }
    const need = necesitaPara(req.method, req.path);
    if (!(await accessService.isAllowed(req.user.id, target.toLowerCase(), need))) throw forbidden();
    next();
  });
}

// Límite de intentos por IP con ventana fija en Redis (compartido entre instancias)
function rateLimit({ redis, max, windowS, name }) {
  return asyncHandler(async (req, res, next) => {
    const key = `rv:rl:${name}:${req.ip}`;
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, windowS);
    if (count > max) {
      res.set('Retry-After', String(windowS));
      throw new AppError('RATE_LIMITED', 'Demasiados intentos, probá de nuevo en un rato', 429);
    }
    next();
  });
}

module.exports = { blockInternal, authUnlessPublic, accessControl, necesitaPara, rateLimit, PUBLIC_ROUTES, RUTAS_TOKEN_CAIDAS };
