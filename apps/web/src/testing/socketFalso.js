// Socket.IO falso para tests del panel: registra lo que el cliente emite y
// permite simular lo que envía el servidor.
export function crearSocketFalso({ aceptar = () => true } = {}) {
  const oyentes = new Map();
  const emitidos = [];
  const socket = {
    connected: false,
    emitidos,
    on(evento, fn) {
      if (!oyentes.has(evento)) oyentes.set(evento, new Set());
      oyentes.get(evento).add(fn);
      return socket;
    },
    emit(evento, datos, ack) {
      emitidos.push({ evento, datos });
      if (evento === 'suscribir' && typeof ack === 'function') {
        ack(aceptar(datos.adultoId) ? { ok: true } : { ok: false, error: 'FORBIDDEN' });
      }
    },
    connect() {
      socket.connected = true;
      socket.servidor('connect');
    },
    disconnect() { socket.connected = false; },
    removeAllListeners() { oyentes.clear(); },
    // Simula un mensaje del servidor
    servidor(evento, datos) {
      oyentes.get(evento)?.forEach((fn) => fn(datos));
    },
    suscripciones: () => emitidos.filter((e) => e.evento === 'suscribir').map((e) => e.datos.adultoId),
  };
  return socket;
}
