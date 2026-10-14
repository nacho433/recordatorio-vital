// Lógica de la vista del cuidador (sin React, testeable)

// Vínculos donde el usuario es el cuidador, separados por estado
export function separarVinculos(rels, cuidadorId) {
  const propios = rels.filter((r) => r.cuidador_id === cuidadorId);
  return {
    activos: propios.filter((r) => r.estado === 'activo'),
    pendientes: propios.filter((r) => r.estado === 'pendiente'),
  };
}

const fmt = new Intl.DateTimeFormat('es-AR', {
  weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
});

const ESTADO_ENTREGA = { enviado: 'Enviado', entregado: 'Recibido en el teléfono', fallido: 'No se pudo enviar' };

// notification_log no guarda el texto ni la persona (minimización de datos).
// Con las reglas actuales, los cuidadores reciben avisos de tomas sin confirmar
// (vinculados a una instancia de recordatorio) y de posibles caídas (sin
// instancia). El detalle completo viaja en el push.
export function describirAviso(entry) {
  const esCaida = !entry.reminder_instance_id;
  return {
    titulo: esCaida ? 'Posible caída' : 'Toma sin confirmar',
    urgente: esCaida,
    cuando: fmt.format(new Date(entry.enviado_en)).replace(',', ''),
    estado: ESTADO_ENTREGA[entry.estado_entrega] ?? entry.estado_entrega,
    nivel: entry.nivel_escalamiento,
  };
}
