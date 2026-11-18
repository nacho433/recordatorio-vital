// Interfaz de proveedor push:
//   send({ tokens, titulo, cuerpo, prioridad, data }) → { estado_entrega, tokensInvalidos }
//   sendData({ tokens, data }) → igual, pero SOLO DE DATOS (Fase 6U.3): sin bloque
//     visible, con prioridad alta de Android para despertar al teléfono en reposo
// - tokens: [{ plataforma, push_token }]
// - tokensInvalidos: tokens que el proveedor rechazó por inexistentes (app
//   desinstalada, token vencido); el servicio los desactiva.
// Se elige con PUSH_PROVIDER: 'stub' (por defecto, desarrollo y tests) o 'fcm'.

// Canales de Android definidos por la app
const CANAL_POR_PRIORIDAD = { maxima: 'emergencias', alta: 'alertas', normal: 'alertas' };

// Códigos de FCM que indican que el token ya no sirve
const CODIGOS_TOKEN_INVALIDO = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

function createStubPushProvider({ logger = console } = {}) {
  return {
    name: 'stub',
    async send({ tokens, prioridad }) {
      if (!tokens.length) return { estado_entrega: 'fallido', tokensInvalidos: [], motivo: 'sin_dispositivos' };
      // No se registra el contenido: puede incluir datos sensibles
      logger.info(`[push-stub] ${tokens.length} dispositivo(s), prioridad ${prioridad}`);
      return { estado_entrega: 'enviado', tokensInvalidos: [] };
    },
    async sendData({ tokens }) {
      if (!tokens.length) return { estado_entrega: 'fallido', tokensInvalidos: [], motivo: 'sin_dispositivos' };
      logger.info(`[push-stub] datos a ${tokens.length} dispositivo(s)`);
      return { estado_entrega: 'enviado', tokensInvalidos: [] };
    },
  };
}

// Firebase Cloud Messaging. Si FCM no responde (red, credenciales), lanza:
// el evento queda sin ack en el bus y se reintenta.
function createFcmPushProvider({ messaging, logger = console }) {
  return {
    name: 'fcm',
    async send({ tokens, titulo, cuerpo, prioridad, data = {} }) {
      if (!tokens.length) return { estado_entrega: 'fallido', tokensInvalidos: [], motivo: 'sin_dispositivos' };
      const lista = tokens.map((t) => t.push_token);
      const res = await messaging.sendEachForMulticast({
        tokens: lista,
        notification: { title: titulo, body: cuerpo },
        // FCM exige que los valores de data sean texto
        data: Object.fromEntries(Object.entries(data).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])),
        android: {
          priority: 'high',
          notification: { channelId: CANAL_POR_PRIORIDAD[prioridad] ?? 'alertas', sound: 'default' },
        },
      });
      const tokensInvalidos = [];
      res.responses.forEach((r, i) => {
        if (!r.success && CODIGOS_TOKEN_INVALIDO.has(r.error?.code)) tokensInvalidos.push(lista[i]);
      });
      if (res.failureCount) logger.info(`[push-fcm] ${res.successCount} ok, ${res.failureCount} con error`);
      return { estado_entrega: res.successCount > 0 ? 'enviado' : 'fallido', tokensInvalidos };
    },
    // Fase 6U.3: mensaje SOLO DE DATOS. Sin bloque notification, Android lo entrega
    // a la app (tarea de fondo) en vez de mostrarlo; la prioridad alta permite
    // despertar al teléfono en reposo (Doze). Vence a los 5 minutos: un pedido
    // de ubicación viejo ya no le sirve a nadie.
    async sendData({ tokens, data = {} }) {
      if (!tokens.length) return { estado_entrega: 'fallido', tokensInvalidos: [], motivo: 'sin_dispositivos' };
      const lista = tokens.map((t) => t.push_token);
      const res = await messaging.sendEachForMulticast({
        tokens: lista,
        data: Object.fromEntries(Object.entries(data).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])),
        android: { priority: 'high', ttl: TTL_DATOS_MS },
      });
      const tokensInvalidos = [];
      res.responses.forEach((r, i) => {
        if (!r.success && CODIGOS_TOKEN_INVALIDO.has(r.error?.code)) tokensInvalidos.push(lista[i]);
      });
      if (res.failureCount) logger.info(`[push-fcm] datos: ${res.successCount} ok, ${res.failureCount} con error`);
      return { estado_entrega: res.successCount > 0 ? 'enviado' : 'fallido', tokensInvalidos };
    },
  };
}

const TTL_DATOS_MS = 5 * 60 * 1000;

// Crea el proveedor según el entorno. Para FCM, las credenciales de la cuenta de
// servicio se leen del archivo indicado en GOOGLE_APPLICATION_CREDENTIALS
// (fuera del repositorio).
function createPushProviderFromEnv(env = process.env, logger = console) {
  if (env.PUSH_PROVIDER !== 'fcm') return createStubPushProvider({ logger });
  const { initializeApp, applicationDefault } = require('firebase-admin/app');
  const { getMessaging } = require('firebase-admin/messaging');
  const app = initializeApp({ credential: applicationDefault() });
  return createFcmPushProvider({ messaging: getMessaging(app), logger });
}

module.exports = { createStubPushProvider, createFcmPushProvider, createPushProviderFromEnv, CANAL_POR_PRIORIDAD };
