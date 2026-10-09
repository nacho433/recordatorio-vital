// Conecta el ciclo de la sesión con la capa offline. Se importa una vez desde
// el layout raíz, antes de montar la UI (define también las tareas de fondo).
import { sessionHooks } from './services';
import { alarmas, motor } from './sync';
import { registrarTareas, desregistrarTareas } from './sync/tareas';
import { pedirPermisoNotificaciones } from './sync/permisos';

sessionHooks.onSignedIn = async (user) => {
  await alarmas.configurar();
  await pedirPermisoNotificaciones();
  if (user.rol === 'adulto_mayor') {
    await registrarTareas();
    motor.sincronizar().catch(() => {});
  }
};

// Antes de cerrar sesión se intenta subir lo pendiente
sessionHooks.beforeSignOut = () => motor.sincronizar();

// Después, el teléfono queda limpio: puede pasar a otra persona
sessionHooks.afterSignOut = async () => {
  await motor.borrarTodo();
  await desregistrarTareas();
};
