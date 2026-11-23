// Tareas que corren con la app en segundo plano o cerrada.
// Deben definirse al cargar el módulo (alcance global), antes de montar la UI.
// - rv-sync: sincronización periódica (Android decide el momento; mínimo 60 min)
//   para refrescar el feed y reprogramar alarmas aunque no se abra la app.
// - rv-notificaciones: recibe la acción "Ya la tomé" con la app cerrada y, desde
//   la 6U.4a, el push de datos que pide la ubicación del teléfono.
// Se importa desde index.js (la entrada de la app), antes que expo-router: con la
// app cerrada, Android carga el bundle sin montar la UI y solo existe lo que se
// evalúa al cargar la entrada.
import { AppRegistry } from 'react-native';
import * as TaskManager from 'expo-task-manager';
import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import { motor } from './index';
import { manejarRespuesta } from './respuestas';
import { receptorUbicacion } from '../ubicacion';

export const TAREA_SYNC = 'rv-sync';
export const TAREA_NOTIFICACIONES = 'rv-notificaciones';

TaskManager.defineTask(TAREA_SYNC, async () => {
  try {
    await motor.sincronizar();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

TaskManager.defineTask(TAREA_NOTIFICACIONES, async ({ data, error }) => {
  if (error || !data) return;
  // Respuestas del usuario a una notificación (tienen actionIdentifier)
  if ('actionIdentifier' in data) {
    await manejarRespuesta(data, motor);
    return;
  }
  // Fase 6U.4a: push de datos "pedir_ubicacion" (app abierta, en fondo o cerrada).
  // Cualquier otro mensaje se ignora.
  try {
    await receptorUbicacion.alRecibirMensaje(data);
  } catch {
    // la respuesta ya anota sus fallas en el diario; la tarea nunca rompe
  }
});

// "Ya la tomé" en la alarma nativa con la app cerrada (docs/fase-3-alarma-nativa.md):
// el módulo la deja guardada y lanza esta tarea sin interfaz. La sincronización
// la recoge primero (con su hora real), la encola y la sube si hay red.
export const TAREA_CONFIRMAR_TOMA = 'rv-confirmar-toma';
AppRegistry.registerHeadlessTask(TAREA_CONFIRMAR_TOMA, () => async () => {
  await motor.sincronizar().catch(() => {});
});

export async function registrarTareas() {
  await BackgroundTask.registerTaskAsync(TAREA_SYNC, { minimumInterval: 60 });
  await Notifications.registerTaskAsync(TAREA_NOTIFICACIONES);
}

export async function desregistrarTareas() {
  if (await TaskManager.isTaskRegisteredAsync(TAREA_SYNC)) await BackgroundTask.unregisterTaskAsync(TAREA_SYNC);
  if (await TaskManager.isTaskRegisteredAsync(TAREA_NOTIFICACIONES)) await Notifications.unregisterTaskAsync(TAREA_NOTIFICACIONES);
}
