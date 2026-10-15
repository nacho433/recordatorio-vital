// Respuesta del usuario a una notificación local de toma.
// - "Ya la tomé": confirma sin abrir la app (también con la app cerrada, por la
//   tarea en segundo plano). Confirmar es idempotente: no importa si llega dos veces.
// - "Responder con la voz": abre la app en la pantalla de voz de esa toma.
import { ACCION_CONFIRMAR, ACCION_VOZ } from './alarmas';

// Devuelve 'confirmada' | 'abrir_voz' | null
export async function manejarRespuesta(respuesta, motor) {
  const instanciaId = respuesta?.notification?.request?.content?.data?.instanciaId;
  if (!instanciaId) return null;
  if (respuesta.actionIdentifier === ACCION_CONFIRMAR) {
    await motor.confirmar(instanciaId, 'toque');
    return 'confirmada';
  }
  if (respuesta.actionIdentifier === ACCION_VOZ) return 'abrir_voz';
  return null;
}

export const rutaDeVoz = (respuesta) => `/voz/${respuesta.notification.request.content.data.instanciaId}`;
