// Conecta el ciclo de la sesión con la capa offline y el push. Se importa una
// vez desde el layout raíz, antes de montar la UI (define también las tareas de fondo).
import { sessionHooks } from './services';
import { alarmas, motor } from './sync';
import { registrarTareas, desregistrarTareas } from './sync/tareas';
import { pedirPermisoNotificaciones } from './sync/permisos';
import { push } from './push';

sessionHooks.onSignedIn = async (user) => {
  await alarmas.configurar();
  await pedirPermisoNotificaciones();
  // Ambos roles reciben push: el cuidador, alertas; el adulto mayor, avisos de cita
  push.registrar();
  if (user.rol === 'adulto_mayor') {
    await registrarTareas();
    motor.sincronizar().catch(() => {});
  }
};

// Antes de cerrar sesión (todavía autenticado): subir lo pendiente y
// desvincular este teléfono de los avisos push
sessionHooks.beforeSignOut = async () => {
  await motor.sincronizar().catch(() => {});
  await push.desregistrar();
};

// Después, el teléfono queda limpio: puede pasar a otra persona
sessionHooks.afterSignOut = async () => {
  await motor.borrarTodo();
  await desregistrarTareas();
};
