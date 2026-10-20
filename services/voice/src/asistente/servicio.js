// Asistente conversacional (Fase 7.6, docs/fase-7-ia.md): proxy a la API de
// Claude. La clave vive solo en este servicio (nunca en el teléfono).
//
// Defensa en dos capas: el filtro por reglas (filtro.js) responde emergencias y
// consultas médicas sin llamar al modelo; el prompt de sistema restringe el resto.
//
// Privacidad: no se guarda el texto de las conversaciones (ni en la base ni en
// los logs); solo un contador diario en Redis. A Claude solo viaja el nombre de
// pila y las tomas de hoy: nunca el ID de la persona ni datos de salud.
const Anthropic = require('@anthropic-ai/sdk');
const { clasificar, RESPUESTAS } = require('./filtro');

const MODELO = 'claude-haiku-5-5';
const MAX_TOKENS = 400;
const LIMITE_DIARIO = 50;
const TIMEOUT_MS = 15000;

const MENSAJES = {
  limite: 'Por hoy ya charlamos bastante. Mañana seguimos. Si necesitás algo, llamá a tu acompañante.',
  sin_servicio: 'El asistente no está disponible en este momento. Si necesitás algo, llamá a tu acompañante.',
  // Rechazo del modelo o respuesta cortada: nunca se muestra algo a medias
  seguro: 'Con eso no te puedo ayudar. Mejor consultalo con tu acompañante.',
};

// Estable (primero) y breve. Las reglas repiten las de la sección 7 de la tesina.
const SISTEMA = [
  'Sos el asistente de Recordatorio Vital, una app que ayuda a personas mayores a recordar sus remedios y citas.',
  'Hablás en español rioplatense, con frases cortas, simples y cálidas. Respondé en 1 a 3 oraciones.',
  'Reglas que no se rompen nunca:',
  '- No diagnosticás, no interpretás síntomas ni valores de salud y no sugerís dosis ni cambios de medicación.',
  '- Ante cualquier consulta médica, decí con amabilidad que lo consulte con su médico o con su acompañante.',
  '- Ante una emergencia, indicá que toque el botón «Necesito ayuda» en la pantalla Hoy.',
  '- No podés hacer acciones en la app (confirmar tomas, cargar remedios, llamar a nadie): nunca digas que hiciste algo. Si te lo piden, explicá dónde se hace en la app.',
  '- Si no sabés algo, decilo. No inventes datos.',
  'Podés ayudar con: qué tomas tiene hoy y a qué hora (según los datos de abajo), cómo usar la app y conversar con calidez.',
].join('\n');

function contexto({ nombre, tomasHoy }) {
  const tomas = tomasHoy.length
    ? tomasHoy.map((t) => `- ${t.hora}: ${t.titulo} (${t.estado === 'confirmado' ? 'ya la tomó' : 'pendiente'})`).join('\n')
    : '- No tiene tomas cargadas para hoy.';
  return `Datos de hoy de la persona${nombre ? ` (se llama ${nombre})` : ''}:\n${tomas}`;
}

// Las vueltas de la app -> mensajes de la API. La primera tiene que ser de la persona.
function aMensajes(mensajes) {
  const desde = mensajes.findIndex((m) => m.rol === 'persona');
  return mensajes.slice(desde).map((m) => ({ role: m.rol === 'persona' ? 'user' : 'assistant', content: m.texto }));
}

function crearCliente(env = process.env) {
  return env.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: TIMEOUT_MS, maxRetries: 1 }) : null;
}

function createAsistente({ anthropic, redis, ahora = () => new Date(), limiteDiario = LIMITE_DIARIO, logger = console }) {
  // Contador diario por persona (lo único que se guarda). Vence solo.
  async function superaLimite(userId) {
    const clave = `rv:asistente:${userId}:${ahora().toISOString().slice(0, 10)}`;
    const n = await redis.incr(clave);
    if (n === 1) await redis.expire(clave, 26 * 3600);
    return n > limiteDiario;
  }

  return {
    async responder({ userId, nombre, tomasHoy = [], mensajes }) {
      const ultimo = mensajes[mensajes.length - 1].texto;

      // Capa 1: reglas. No se llama al modelo ni se cuenta en el límite.
      const clase = clasificar(ultimo);
      if (clase) return { respuesta: RESPUESTAS[clase], origen: 'derivacion' };

      if (!anthropic) return { respuesta: MENSAJES.sin_servicio, origen: 'sin_servicio' };
      if (await superaLimite(userId)) return { respuesta: MENSAJES.limite, origen: 'limite' };

      // Capa 2: el modelo, con el prompt restrictivo y contexto mínimo
      let r;
      try {
        r = await anthropic.messages.create({
          model: MODELO,
          max_tokens: MAX_TOKENS,
          output_config: { effort: 'low' },
          system: [{ type: 'text', text: SISTEMA }, { type: 'text', text: contexto({ nombre, tomasHoy }) }],
          messages: aMensajes(mensajes),
        });
      } catch (err) {
        // Solo el tipo de error: nunca el contenido de la conversación
        logger.error?.('[voice] asistente no disponible:', err instanceof Anthropic.APIError ? `${err.status}` : err.name);
        return { respuesta: MENSAJES.sin_servicio, origen: 'sin_servicio' };
      }

      const texto = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
      if (r.stop_reason === 'refusal' || r.stop_reason === 'max_tokens' || !texto) {
        logger.warn?.('[voice] asistente: respuesta reemplazada por mensaje seguro:', r.stop_reason);
        return { respuesta: MENSAJES.seguro, origen: 'derivacion' };
      }
      return { respuesta: texto, origen: 'modelo' };
    },
  };
}

module.exports = { createAsistente, crearCliente, MODELO, MAX_TOKENS, LIMITE_DIARIO, MENSAJES, SISTEMA, contexto, aMensajes };
