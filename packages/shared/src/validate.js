// Validación de entrada con zod. Los valores ya validados quedan en req.valid.
const { z } = require('zod');
const { AppError } = require('./errors');

// Zona horaria IANA válida (acepta alias como America/Argentina/Buenos_Aires)
function isValidTimeZone(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const zTimeZone = z.string().max(64).refine(isValidTimeZone, { message: 'Zona horaria inválida' });

function validate(schemas) {
  return (req, res, next) => {
    req.valid = req.valid || {};
    for (const part of ['params', 'query', 'body']) {
      if (!schemas[part]) continue;
      const result = schemas[part].safeParse(req[part] ?? {});
      if (!result.success) {
        const details = result.error.issues.map((i) => ({
          campo: [part, ...i.path].join('.'),
          mensaje: i.message,
        }));
        return next(new AppError('VALIDATION_ERROR', 'Datos de entrada inválidos', 400, details));
      }
      req.valid[part] = result.data;
    }
    next();
  };
}

// Se reexporta z para que todos los servicios usen la misma instancia de zod
module.exports = { z, validate, isValidTimeZone, zTimeZone };
