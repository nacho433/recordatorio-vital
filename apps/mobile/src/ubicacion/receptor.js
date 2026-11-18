// Fase 6U.4a: receptor del pedido de ubicación en segundo plano.
//
// CONTRATO DE UN RECEPTOR (lo que el resto de la app usa; no depende de cómo se
// despierta al teléfono):
//   {
//     nombre: 'expo' | 'nativo',
//     // La tarea de notificaciones le pasa cada mensaje que no es una acción del
//     // usuario. Devuelve true si era un pedido de ubicación (respondido o no).
//     alRecibirMensaje(mensaje): Promise<boolean>,
//     // U8 (6U.4b): con la app abierta y el id del pedido en la mano (la
//     // respuesta de la caída), responde ya, sin esperar al push. Si después
//     // llega el push del mismo pedido, no se responde dos veces.
//     responderEnPrimerPlano({ pedidoId, motivo }): Promise<entrada>,
//     // Diario de diagnóstico, siempre con el mismo formato de entrada
//     // (ver ./respuesta.js), para que la prueba en el A52 mida igual a ambos.
//     diario: { leer(): Promise<entrada[]>, vaciar(): Promise<void> },
//   }
//
// - receptorExpo (hoy): expo-notifications entrega el push de datos a la tarea
//   rv-notificaciones (también con la app cerrada) y el núcleo JS obtiene la
//   posición con expo-location y la envía con @rv/client.
// - receptorNativo (si la prueba en el A52 resulta poco confiable): un servicio
//   Kotlin con FusedLocationProvider responde sin cargar JS. Implementaría este
//   mismo contrato: alRecibirMensaje devolvería true sin hacer nada (el mensaje
//   ya lo atendió el lado nativo), responderEnPrimerPlano podría seguir usando
//   el núcleo JS (la app está abierta) y diario leería las entradas que escribe
//   el módulo nativo. El servidor, el push y las pantallas no cambian.
import { datosDePedido } from './respuesta';

export function crearReceptorExpo({ respuesta, diario, estadoApp = () => 'desconocido' }) {
  return {
    nombre: 'expo',
    diario,
    async alRecibirMensaje(mensaje) {
      const pedido = datosDePedido(mensaje);
      if (!pedido) return false;
      await respuesta.responder(pedido, { via: `expo:${estadoApp()}` });
      return true;
    },
    responderEnPrimerPlano(pedido) {
      return respuesta.responder(pedido, { via: 'primer_plano' });
    },
  };
}
