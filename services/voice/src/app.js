// Servicio voice: registra métricas de las confirmaciones por voz para evaluar
// el uso de la voz en la tesina. El reconocimiento ocurre en el teléfono: acá
// nunca llega audio ni texto dicho, solo metadatos.
//
// POST /voice/interactions          → el adulto mayor registra las suyas (user_id del JWT)
// GET  /voice/users/:userId/resumen → métricas propias de voice; el gateway
//                                      exige permiso de lectura sobre esa persona
// La comparación voz/toque NO se calcula acá: esos datos son de reminders (regla 3).
//
// POST /voice/asistente            → asistente conversacional (Fase 7.6), solo el
//                                      adulto mayor. Proxy a Claude: la clave vive acá.
//                                      No se guarda el texto de las conversaciones.
const express = require('express');
const {
  asyncHandler, errorHandler, notFoundHandler, requireAuth, requireRole, validate, z, ROLES, AppError,
} = require('@rv/shared');
const interacciones = require('./data/interacciones');

const SERVICE = 'voice';
const MARGEN_RELOJ_MS = 5 * 60 * 1000;

const HORA = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const listaTomas = z.array(z.strictObject({
  titulo: z.string().trim().min(1).max(120),
  hora: HORA,
  estado: z.enum(['pendiente', 'notificado', 'confirmado', 'omitido']),
})).max(12).default([]);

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
  asistente: z.strictObject({
    nombre: z.string().trim().max(40).optional(),
    // Fecha local de la persona (la del teléfono), para que el modelo sepa qué día es hoy
    hoy: z.iso.date().optional(),
    tomas_hoy: listaTomas,
    tomas_manana: listaTomas,
    // Citas de los próximos 7 días: solo título, fecha y hora (sin notas, lugar ni ids)
    citas: z.array(z.strictObject({
      titulo: z.string().trim().min(1).max(120),
      fecha: z.iso.date(),
      hora: HORA,
    })).max(10).default([]),
    mensajes: z.array(z.strictObject({
      rol: z.enum(['persona', 'asistente']),
      texto: z.string().trim().min(1).max(500),
    })).min(1).max(6),
    // zod 4 ejecuta el refine aunque la lista no cumpla el mínimo: se protege el acceso
  }).refine((b) => !Array.isArray(b.mensajes) || b.mensajes.at(-1)?.rol === 'persona', {
    message: 'El último mensaje tiene que ser de la persona', path: ['mensajes'],
  }),
};

const porcentaje = (parte, total) => (total ? Math.round((parte * 100) / total) : null);

function createApp({ ahora = () => new Date(), asistente = null } = {}) {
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

  app.post('/voice/asistente', requireAuth, requireRole(ROLES.ADULTO_MAYOR), validate({ body: esquemas.asistente }),
    asyncHandler(async (req, res) => {
      if (!asistente) throw new AppError('SERVICE_UNAVAILABLE', 'El asistente no está disponible', 503);
      const { nombre, hoy, tomas_hoy: tomasHoy, tomas_manana: tomasManana, citas, mensajes } = req.valid.body;
      res.json(await asistente.responder({ userId: req.user.id, nombre, hoy, tomasHoy, tomasManana, citas, mensajes }));
    }));

  app.use(notFoundHandler);
  app.use(errorHandler());
  return app;
}

module.exports = { createApp, SERVICE };
