// Errores de aplicación y formato de respuesta uniforme: { error: { code, message } }

class AppError extends Error {
  constructor(code, message, status = 400, details) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const notFound = (msg = 'Recurso no encontrado') => new AppError('NOT_FOUND', msg, 404);
const forbidden = (msg = 'Acceso denegado') => new AppError('FORBIDDEN', msg, 403);
const unauthorized = (msg = 'No autenticado') => new AppError('UNAUTHORIZED', msg, 401);
const conflict = (msg = 'Conflicto con el estado actual') => new AppError('CONFLICT', msg, 409);

// Express 4 no captura promesas rechazadas: este wrapper las deriva al errorHandler
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Ruta inexistente
function notFoundHandler(req, res, next) {
  next(notFound('Ruta no encontrada'));
}

// Middleware final: nunca expone stack, SQL ni datos internos
function errorHandler(logger = console) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    if (err instanceof AppError) {
      const body = { error: { code: err.code, message: err.message } };
      if (err.details) body.error.details = err.details;
      return res.status(err.status).json(body);
    }
    // JSON mal formado (body-parser)
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'JSON inválido' } });
    }
    logger.error('[error]', err);
    return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Error interno' } });
  };
}

module.exports = {
  AppError, notFound, forbidden, unauthorized, conflict, asyncHandler, notFoundHandler, errorHandler,
};
