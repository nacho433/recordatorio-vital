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
