// Validación de entrada con zod. Los valores ya validados quedan en req.valid.
const { AppError } = require('./errors');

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

module.exports = { validate };
