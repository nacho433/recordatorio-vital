// Texto de los anuncios en vivo. Informan hechos y sugieren contactar a la
// persona; no interpretan clínicamente (regla 7.1).
const fmtHora = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });

export function textoDeEvento(evento, nombre = 'La persona') {
  const h = (iso) => fmtHora.format(new Date(iso));
  switch (evento.tipo) {
    case 'reminders.toma_confirmada':
      return { texto: `${nombre} confirmó la toma de las ${h(evento.programado_para)}.`, urgente: false };
    case 'reminders.toma_omitida':
      return { texto: `${nombre} no confirmó la toma de las ${h(evento.programado_para)}.`, urgente: false };
    case 'reminders.cita_proxima':
      return { texto: `${nombre} tiene una cita a las ${h(evento.fecha_hora)}.`, urgente: false };
    case 'health.caida_detectada':
      return { texto: `Posible caída de ${nombre}. Comunicate con la persona y, si no responde, con emergencias.`, urgente: true };
    case 'acceso_revocado':
      return { texto: `${nombre} quitó tu acceso.`, urgente: false };
    default:
      return null;
  }
}
