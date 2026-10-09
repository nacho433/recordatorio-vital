// Respuesta del usuario a una notificación local (botón "Ya la tomé").
// La usan tanto el listener con la app abierta como la tarea en segundo plano
// (app cerrada); confirmar es idempotente, así que no importa si llegan ambas.
import { ACCION_CONFIRMAR } from './alarmas';

export async function manejarRespuesta(respuesta, motor) {
  const instanciaId = respuesta?.notification?.request?.content?.data?.instanciaId;
  if (respuesta?.actionIdentifier === ACCION_CONFIRMAR && instanciaId) {
    await motor.confirmar(instanciaId, 'toque');
    return true;
  }
  return false;
}
