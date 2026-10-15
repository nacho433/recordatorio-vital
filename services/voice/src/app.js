// Servicio voice: registra métricas de las confirmaciones por voz para evaluar
// el uso de la voz en la tesina. El reconocimiento ocurre en el teléfono: acá
// nunca llega audio ni texto dicho, solo metadatos.
//
// POST /voice/interactions          → el adulto mayor registra las suyas (user_id del JWT)
// GET  /voice/users/:userId/resumen → métricas propias de voice; el gateway
//                                      exige permiso de lectura sobre esa persona
// La comparación voz/toque NO se calcula acá: esos datos son de reminders (regla 3).
const express = require('express');
const {
  asyncHandler, errorHandler, notFoundHandler, requireAuth, requireRole, validate, z, ROLES, AppError,
} = require('@rv/shared');
const interacciones = require('./data/interacciones');

const SERVICE = 'voice';
const MARGEN_RELOJ_MS = 5 * 60 * 1000;

const esquemas = {
  interaccion: z.strictObject({
    intencion: z.enum(['confirmar', 'negar', 'no_entendido']),
    exito: z.boolean(),
    intentos: z.number().int().min(1).max(5),
    duracion_ms: z.number().int().min(0).max(10 * 60 * 1000).nullable().optional(),
    reconocido_en: z.iso.datetime({ offset: true }).transform((s) => new Date(s)),
  }).refine((i) => !i.exito || i.intencion === 'confirmar', {
    message: 'Solo una confirmación puede ser exitosa', path: ['exito'],
  }),
  userParam: z.object({ userId: z.uuid() }),
  resumen: z.object({ dias: z.coerce.number().int().min(1).max(365).default(30) }),
};

const porcentaje = (parte, total) => (total ? Math.round((parte * 100) / total) : null);

function createApp({ ahora = () => new Date() } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '20kb' }));

  app.get('/health', (req, res) => res.json({ service: SERVICE, status: 'ok' }));

  app.post('/voice/interactions', requireAuth, requireRole(ROLES.ADULTO_MAYOR), validate({ body: esquemas.interaccion }),
    asyncHandler(async (req, res) => {
      if (req.valid.body.reconocido_en.getTime() > ahora().getTime() + MARGEN_RELOJ_MS) {
        throw new AppError('VALIDATION_ERROR', 'reconocido_en no puede estar en el futuro', 400);
      }
      res.status(201).json(await interacciones.insertar(req.user.id, req.valid.body));
    }));

  app.get('/voice/users/:userId/resumen', requireAuth, validate({ params: esquemas.userParam, query: esquemas.resumen }),
    asyncHandler(async (req, res) => {
      const { dias } = req.valid.query;
      const desde = new Date(ahora().getTime() - dias * 24 * 3600 * 1000);
      const a = await interacciones.agregados(req.valid.params.userId, desde);
      res.json({
        dias,
        interacciones: a.interacciones,
        reconocidas: a.reconocidas,
        tasa_reconocimiento: porcentaje(a.reconocidas, a.interacciones),
        exitosas: a.exitosas,
        tasa_exito: porcentaje(a.exitosas, a.interacciones),
        negadas: a.negadas,
        intentos_promedio: a.interacciones ? Math.round(a.intentos_promedio * 10) / 10 : null,
        duracion_promedio_ms: a.interacciones ? Math.round(a.duracion_promedio_ms) : null,
      });
    }));

  app.use(notFoundHandler);
  app.use(errorHandler());
  return app;
}

module.exports = { createApp, SERVICE };
