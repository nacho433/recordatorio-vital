// Tareas que corren con la app en segundo plano o cerrada.
// Deben definirse al cargar el módulo (alcance global), antes de montar la UI.
// - rv-sync: sincronización periódica (Android decide el momento; mínimo 60 min)
//   para refrescar el feed y reprogramar alarmas aunque no se abra la app.
// - rv-notificaciones: recibe la acción "Ya la tomé" con la app cerrada.
import * as TaskManager from 'expo-task-manager';
import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import { motor } from './index';
import { manejarRespuesta } from './respuestas';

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
  // Solo interesan las respuestas del usuario (tienen actionIdentifier)
  if ('actionIdentifier' in data) await manejarRespuesta(data, motor);
});

export async function registrarTareas() {
  await BackgroundTask.registerTaskAsync(TAREA_SYNC, { minimumInterval: 60 });
  await Notifications.registerTaskAsync(TAREA_NOTIFICACIONES);
}

export async function desregistrarTareas() {
  if (await TaskManager.isTaskRegisteredAsync(TAREA_SYNC)) await BackgroundTask.unregisterTaskAsync(TAREA_SYNC);
  if (await TaskManager.isTaskRegisteredAsync(TAREA_NOTIFICACIONES)) await Notifications.unregisterTaskAsync(TAREA_NOTIFICACIONES);
}
