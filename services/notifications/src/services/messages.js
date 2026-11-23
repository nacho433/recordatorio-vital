// Textos de los avisos. Informan hechos y sugieren contactar a la persona o a
// un profesional; nunca interpretan clínicamente (regla 7.1).

const PRIORIDAD = { toma_omitida: 'alta', cita_proxima: 'normal', caida_detectada: 'maxima', riesgo_adherencia: 'normal', tendencia_pa_riesgo: 'alta' };

// "en 24 h", "en 2 h" o "en 30 minutos" (los eventos viejos traen solo horas)
function textoAnticipacion({ anticipacion_minutos: m, anticipacion_horas: h }) {
  if (Number.isFinite(m)) return m % 60 === 0 ? `${m / 60} h` : `${m} minutos`;
  return `${h} h`;
}

function horaLocal(instante, zona) {
  return new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zona })
    .format(new Date(instante));
}

function build(condicion, payload, usuario) {
  const nombre = usuario.nombre_completo;
  switch (condicion) {
    case 'toma_omitida':
      return {
        titulo: 'Toma sin confirmar',
        cuerpo: `${nombre} no confirmó la toma de las ${horaLocal(payload.programado_para, usuario.zona_horaria)}.`,
      };
    case 'cita_proxima':
      return {
        titulo: 'Recordatorio de cita',
        cuerpo: `${payload.titulo} en ${textoAnticipacion(payload)}`
          + ` (${horaLocal(payload.fecha_hora, usuario.zona_horaria)})${payload.lugar ? ` — ${payload.lugar}` : ''}.`,
      };
    // Alerta proactiva: un recordatorio amable. No menciona riesgo ni probabilidad,
    // no juzga a la persona y no interpreta nada (regla 7.1).
    case 'riesgo_adherencia':
      return {
        titulo: 'En un rato te toca',
        cuerpo: `En un rato te toca tu ${payload.medicamento} (a las ${horaLocal(payload.objetivo_en, usuario.zona_horaria)}).`,
      };
    // Tendencia de presión: dato neutro (sirve para subida o bajada), sin
    // valores ni interpretación; sugiere consultar al médico (regla 7.1)
    case 'tendencia_pa_riesgo':
      return {
        titulo: 'Cambio en las mediciones de presión',
        cuerpo: `Notamos un cambio en las mediciones de presión de ${nombre} de los últimos días. Conviene comentarlo con su médico.`,
      };
    case 'caida_detectada':
      return {
        titulo: 'Posible caída detectada',
        cuerpo: `Se detectó una posible caída de ${nombre}. Comunicate con la persona y, si no responde, con emergencias.`,
      };
    default:
      throw new Error(`Condición desconocida: ${condicion}`);
  }
}

module.exports = { build, PRIORIDAD };
