// Tiempo real para el panel del cuidador (Socket.IO en el gateway).
//
// - Conexión autenticada con el JWT (el mismo que usa la API).
// - Cada socket entra a la sala de su usuario (usuario:<id>) y, a pedido, a la
//   sala de cada persona que acompaña (adulto:<id>), solo si tiene permiso de
//   lectura según auth (mismo accessService y cache que las rutas HTTP).
// - Las suscripciones se revalidan periódicamente: si el adulto revoca el
//   vínculo, el socket deja la sala aunque siga conectado.
// - El gateway escucha el bus y reenvía cada evento solo a la sala que
//   corresponde, con datos mínimos (sin detalle clínico).
//
// Con más de una instancia del gateway hace falta el adaptador de Redis de
// Socket.IO (Fase 9); hoy hay una sola.
const { EVENTS, verifyAccessToken } = require('@rv/shared');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GRUPO_BUS = 'gateway-realtime';

const salaUsuario = (id) => `usuario:${id}`;
const salaAdulto = (id) => `adulto:${id}`;

// Eventos sobre una persona → sala de esa persona
// Fase 6U.3: health.ubicacion_lista avisa que el teléfono respondió un pedido. Solo
// identificadores: el panel la pide por GET, donde el gateway exige el permiso.
const EVENTOS_DE_PERSONA = [EVENTS.TOMA_CONFIRMADA, EVENTS.TOMA_OMITIDA, EVENTS.CITA_PROXIMA, EVENTS.CAIDA_DETECTADA,
  EVENTS.UBICACION_LISTA];

// Datos mínimos que viajan al panel
function resumirEvento({ type, occurredAt, payload }) {
  const base = { tipo: type, ocurrido_en: occurredAt };
  switch (type) {
    case EVENTS.TOMA_CONFIRMADA:
      return { ...base, adulto_id: payload.user_id, instance_id: payload.instance_id, programado_para: payload.programado_para, confirmado_en: payload.confirmado_en, canal: payload.canal };
    case EVENTS.TOMA_OMITIDA:
      return { ...base, adulto_id: payload.user_id, instance_id: payload.instance_id, programado_para: payload.programado_para };
    case EVENTS.CITA_PROXIMA:
      return { ...base, adulto_id: payload.user_id, appointment_id: payload.appointment_id, fecha_hora: payload.fecha_hora };
    case EVENTS.CAIDA_DETECTADA:
      return { ...base, adulto_id: payload.user_id };
    case EVENTS.UBICACION_LISTA:
      return { ...base, adulto_id: payload.user_id, pedido_id: payload.pedido_id };
    case EVENTS.NOTIFICACION_ENVIADA:
      return { ...base, notification_id: payload.id, condicion: payload.condicion, estado_entrega: payload.estado_entrega };
    default:
      return null;
  }
}

function createRealtime({ io, bus, accessService, revalidarCadaMs = 60000, logger = console }) {
  // Autenticación del handshake
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    try {
      const claims = verifyAccessToken(token);
      socket.data.user = { id: claims.sub, rol: claims.rol };
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket) => {
    const { user } = socket.data;
    socket.join(salaUsuario(user.id));
    const adultos = new Set();

    socket.on('suscribir', async ({ adultoId } = {}, responder = () => {}) => {
      if (typeof adultoId !== 'string' || !UUID_RE.test(adultoId)) return responder({ ok: false, error: 'VALIDATION_ERROR' });
      try {
        if (!(await accessService.isAllowed(user.id, adultoId.toLowerCase(), 'lectura'))) {
          return responder({ ok: false, error: 'FORBIDDEN' });
        }
      } catch {
        return responder({ ok: false, error: 'SERVICE_UNAVAILABLE' });
      }
      const id = adultoId.toLowerCase();
      adultos.add(id);
      socket.join(salaAdulto(id));
      responder({ ok: true });
    });

    socket.on('desuscribir', ({ adultoId } = {}) => {
      if (typeof adultoId !== 'string') return;
      adultos.delete(adultoId.toLowerCase());
      socket.leave(salaAdulto(adultoId.toLowerCase()));
    });

    // Revalidación periódica: un vínculo revocado corta el flujo de eventos
    const timer = setInterval(async () => {
      for (const id of adultos) {
        try {
          if (!(await accessService.isAllowed(user.id, id, 'lectura'))) {
            adultos.delete(id);
            socket.leave(salaAdulto(id));
            socket.emit('acceso_revocado', { adulto_id: id });
          }
        } catch {
          // auth no responde: se mantiene hasta la próxima revalidación
        }
      }
    }, revalidarCadaMs);
    socket.on('disconnect', () => clearInterval(timer));
  });

  // Fase 6U.3: "pedido de ubicación respondido" solo para quienes HOY tienen el
  // permiso de ubicación (incluye a quien pidió, si lo conserva). Ni siquiera el
  // metadato llega a un acompañante de solo lectura. El permiso se consulta a
  // auth sin caché, como en la API; si auth no responde, ese socket no lo recibe.
  async function reenviarUbicacionLista(evento) {
    const sockets = await io.in(salaAdulto(evento.adulto_id)).fetchSockets();
    for (const s of sockets) {
      const quien = s.data.user?.id;
      try {
        if (quien && (await accessService.isAllowed(quien, evento.adulto_id, 'ubicacion'))) s.emit('evento', evento);
      } catch {
        logger.error('[gateway] no se pudo verificar el permiso de ubicación para el tiempo real');
      }
    }
  }

  async function reenviar(envelope) {
    const evento = resumirEvento(envelope);
    if (!evento) return;
    if (envelope.type === EVENTS.UBICACION_LISTA) {
      await reenviarUbicacionLista(evento);
    } else if (envelope.type === EVENTS.NOTIFICACION_ENVIADA) {
      io.to(salaUsuario(envelope.payload.destinatario_id)).emit('evento', evento);
    } else if (evento.adulto_id) {
      io.to(salaAdulto(evento.adulto_id)).emit('evento', evento);
    }
  }

  async function iniciar() {
    await bus.subscribe(GRUPO_BUS, [...EVENTOS_DE_PERSONA, EVENTS.NOTIFICACION_ENVIADA], reenviar);
    logger.info?.('[gateway] tiempo real escuchando el bus');
  }

  return { iniciar, reenviar };
}

module.exports = { createRealtime, resumirEvento, salaAdulto, salaUsuario };
