// Lo que la app dice en voz alta durante la confirmación por voz.
// Frases cortas y claras. Nunca dan indicaciones médicas (regla 7.1).

export const TEXTOS_VOZ = {
  pregunta: (titulo) => `Es hora de tu ${titulo}. ¿Ya la tomaste?`,
  reintento: (titulo) => `No te entendí bien. ¿Ya tomaste tu ${titulo}? Decime sí o no.`,
  // Ante una pregunta (dosis, efectos): derivar y volver a la confirmación
  derivarPregunta: (titulo) =>
    `Eso conviene consultarlo con tu médico o con quien te acompaña. Ahora decime: ¿ya tomaste tu ${titulo}? Sí o no.`,
  confirmado: 'Listo, quedó registrado. ¡Gracias!',
  negado: 'De acuerdo. Cuando la tomes, avisame.',
  alternativa: 'No te entendí. Podés tocar el botón para responder.',
};

// Agendar por voz (Fase 5b). Solo registran lo que dice la persona: nunca
// sugieren dosis ni horarios (regla 7.1).
export const TEXTOS_AGENDA = {
  preguntaTipo: '¿Querés agendar un turno o una medicación?',
  reintentoTipo: 'No te entendí. Decí "turno" o "medicación".',
  pedirMedicacion: 'Para agendar una nueva medicación, decí el nombre de la medicación y la hora de consumo.',
  pedirCita: 'Para agendar un turno, decí de qué es, el día y la hora.',
  pedirNombre: '¿Cómo se llama el remedio?',
  pedirHora: '¿A qué hora lo tomás?',
  pedirPrimeraHora: '¿A qué hora es la primera toma?',
  pedirTitulo: '¿De qué es el turno?',
  pedirFecha: '¿Qué día es el turno?',
  pedirHoraCita: '¿A qué hora es el turno?',
  fechaPasada: 'Ese día y esa hora ya pasaron. ¿Qué día es el turno?',
  frecuenciaDias: 'Por ahora, con la voz solo se agendan remedios de todos los días. Para otros casos, usá el formulario.',
  frecuenciaInvalida: 'No entendí cada cuántas horas. Podés decir cada 4, 6, 8, 12 o 24 horas.',
  demasiadosHorarios: 'Son demasiados horarios. Se pueden agendar hasta 6 por día.',
  // Tratamientos por un tiempo (5c): "por un mes" es ambiguo (D5)
  duracionMes: 'Decímelo en días o en semanas. ¿Por cuánto tiempo lo tomás?',
  duracionInvalida: 'Revisá cuánto tiempo: puede ser de 1 a 365 días. ¿Por cuánto tiempo lo tomás?',
  noEntendi: 'No te entendí bien. Probá de nuevo.',
  reintentoConfirmacion: 'No te entendí. ¿Está bien así? Decí sí o no.',
  negado: 'De acuerdo, empecemos de nuevo.',
  guardadoMedicacion: 'Listo, el remedio quedó agendado.',
  guardadoCita: 'Listo, el turno quedó agendado.',
  sinConexion: 'No hay conexión, así que no se pudo agendar. Probá de nuevo más tarde.',
  falla: 'No se pudo agendar. Probá de nuevo más tarde o usá el formulario.',
  alternativa: 'No te pude entender. Podés cargarlo con el formulario.',
  cancelado: 'Listo, no agendo nada.',
};
