// Respuesta del usuario a una notificación local de toma o de control de presión.
// - "Ya la tomé": confirma sin abrir la app (también con la app cerrada, por la
//   tarea en segundo plano). Confirmar es idempotente: no importa si llega dos veces.
// - "Responder con la voz": abre la app en la pantalla de voz de esa toma.
// - Tocar el aviso de un control de presión (6R.6b): abre la guía de preparación.
import { ACCION_CONFIRMAR, ACCION_VOZ } from './alarmas';

// Lo que expo-notifications pone en actionIdentifier al tocar la notificación misma
export const ACCION_TOCAR = 'expo.modules.notifications.actions.DEFAULT';

const datos = (respuesta) => respuesta?.notification?.request?.content?.data;

// Devuelve 'confirmada' | 'abrir_voz' | 'abrir_guia' | null
export async function manejarRespuesta(respuesta, motor) {
  const instanciaId = datos(respuesta)?.instanciaId;
  if (!instanciaId) return null;
  if (respuesta.actionIdentifier === ACCION_CONFIRMAR) {
    await motor.confirmar(instanciaId, 'toque');
    return 'confirmada';
  }
  if (respuesta.actionIdentifier === ACCION_VOZ) return 'abrir_voz';
  if (respuesta.actionIdentifier === ACCION_TOCAR && datos(respuesta).tipo_origen === 'medicion_presion') return 'abrir_guia';
  return null;
}

export const rutaDeVoz = (respuesta) => `/voz/${datos(respuesta).instanciaId}`;
export const rutaDeGuia = (respuesta) => `/medir-presion/${datos(respuesta).instanciaId}`;

// Pantalla a abrir según la respuesta (o null)
export function rutaDeRespuesta(accion, respuesta) {
  if (accion === 'abrir_voz') return rutaDeVoz(respuesta);
  if (accion === 'abrir_guia') return rutaDeGuia(respuesta);
  return null;
}
