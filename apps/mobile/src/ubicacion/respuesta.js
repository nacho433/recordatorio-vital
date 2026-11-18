// Fase 6U.4a: el teléfono responde un pedido de ubicación (docs/fase-6u-ubicacion.md).
// Núcleo puro, sin módulos nativos: todo se inyecta para testearlo y para que
// el mecanismo que despierta al teléfono (Expo hoy, nativo si la prueba en el
// A52 lo exige) sea un reemplazo y no una reescritura (ver ./receptor.js).
//
// Contrato con el servidor (no cambia con el mecanismo):
//   push de datos { tipo: 'pedir_ubicacion', pedido_id, motivo }  →  POST /salud/ubicacion
//
// El diario de diagnóstico guarda cómo salió cada respuesta (vía, tiempos,
// resultado) y NUNCA coordenadas: sirve para medir la confiabilidad en el A52.

export const TIPO_PEDIDO = 'pedir_ubicacion';
export const ESPERA_POSICION_MS = 20000;
const MOTIVOS = new Set(['pedido', 'caida']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function comoObjeto(valor) {
  if (valor && typeof valor === 'object') return valor;
  if (typeof valor !== 'string') return null;
  try {
    const obj = JSON.parse(valor);
    return obj && typeof obj === 'object' ? obj : null;
  } catch {
    return null;
  }
}

// Los datos del push pueden llegar en distintas formas según el estado de la app
// y la versión de expo-notifications: planos, dentro de data, como JSON en
// data.dataString o dentro de una Notification (request.content.data o
// request.trigger.remoteMessage.data). Se buscan en todas.
function candidatos(mensaje) {
  const base = comoObjeto(mensaje);
  if (!base) return [];
  const data = comoObjeto(base.data);
  const request = base.request ?? base.notification?.request;
  return [
    base,
    data,
    comoObjeto(data?.dataString),
    comoObjeto(base.dataString),
    comoObjeto(request?.content?.data),
    comoObjeto(request?.trigger?.remoteMessage?.data),
  ].filter(Boolean);
}

// { pedidoId, motivo } si el mensaje es un pedido de ubicación válido; si no, null
export function datosDePedido(mensaje) {
  for (const c of candidatos(mensaje)) {
    if (c.tipo !== TIPO_PEDIDO) continue;
    if (typeof c.pedido_id !== 'string' || !UUID_RE.test(c.pedido_id)) return null;
    return { pedidoId: c.pedido_id.toLowerCase(), motivo: MOTIVOS.has(c.motivo) ? c.motivo : 'pedido' };
  }
  return null;
}

function codigoDeError(err) {
  return err?.code ?? (err?.status ? `HTTP_${err.status}` : 'ERROR');
}

// obtenerPosicion(): { lat, lon, obtenida_en, fuente } o null (nunca debería lanzar)
// enviar({lat, lon}, obtenida_en, pedidoId): endpoints.enviarUbicacion
// leerPermiso(): 'todo_el_tiempo' | 'solo_en_uso' | 'no' (opcional, para el diario)
// diario: { anotar(entrada) } (opcional)
export function crearRespuestaUbicacion({ obtenerPosicion, enviar, leerPermiso = async () => null, diario = null, ahora = () => Date.now() }) {
  // El mismo pedido puede llegar dos veces (reintento de FCM, tarea y oyente):
  // dentro de este proceso se responde una sola vez. El servidor también lo tolera.
  const vistos = new Map();

  async function responder({ pedidoId, motivo }, { via = 'desconocida' } = {}) {
    if (vistos.has(pedidoId)) return vistos.get(pedidoId);
    const trabajo = (async () => {
      const inicio = ahora();
      const permiso = await leerPermiso().catch(() => null);
      let pos = null;
      try {
        pos = await obtenerPosicion();
      } catch {
        pos = null;
      }
      const msPosicion = ahora() - inicio;
      let resultado = 'sin_posicion';
      let error = null;
      if (pos) {
        try {
          await enviar({ lat: pos.lat, lon: pos.lon }, pos.obtenida_en, pedidoId);
          resultado = 'enviada';
        } catch (err) {
          resultado = 'error_envio';
          error = codigoDeError(err);
        }
      }
      const entrada = {
        en: new Date(inicio).toISOString(),
        pedido: pedidoId.slice(0, 8), // solo para cruzarlo con el script de medición
        motivo,
        via,
        permiso,
        resultado,
        fuente: pos?.fuente ?? null,
        ms_posicion: msPosicion,
        ms_total: ahora() - inicio,
        ...(error && { error }),
      };
      try {
        await diario?.anotar(entrada);
      } catch {
        // el diario es diagnóstico: nunca impide responder
      }
      return entrada;
    })();
    vistos.set(pedidoId, trabajo);
    if (vistos.size > 50) vistos.delete(vistos.keys().next().value);
    return trabajo;
  }

  return { responder };
}
