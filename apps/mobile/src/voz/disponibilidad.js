// ¿Se puede ofrecer la confirmación por voz en este teléfono? (lógica pura)
// Requisitos: Android 13+ (reconocimiento en el dispositivo), servicio de
// reconocimiento disponible y el idioma español descargado para uso sin red.
// Si algo falta, la app ofrece solo los botones (o descargar el idioma).

export const IDIOMA_PREFERIDO = 'es-AR';

export function evaluarDisponibilidad({ plataforma, version, reconocimientoDisponible, enDispositivo, locales = [], instalados = [] }) {
  if (plataforma !== 'android' || Number(version) < 33) return { disponible: false, motivo: 'version' };
  if (!reconocimientoDisponible || !enDispositivo) return { disponible: false, motivo: 'sin_reconocedor' };

  const esEspanol = (l) => /^es([-_]|$)/i.test(l);
  const instalado = [IDIOMA_PREFERIDO, ...instalados].find((l) => instalados.includes(l) && esEspanol(l));
  if (instalado) return { disponible: true, idioma: instalado };

  const descargable = [IDIOMA_PREFERIDO, ...locales].find((l) => locales.includes(l) && esEspanol(l));
  if (descargable) return { disponible: false, motivo: 'idioma_no_descargado', idioma: descargable };
  return { disponible: false, motivo: 'sin_idioma' };
}

// Mensajes para la persona, en lenguaje simple
export const MENSAJES_NO_DISPONIBLE = {
  version: 'Este teléfono no permite responder con la voz. Podés usar los botones.',
  sin_reconocedor: 'Este teléfono no tiene el reconocimiento de voz disponible. Podés usar los botones.',
  idioma_no_descargado: 'Para responder con la voz sin internet, el teléfono necesita descargar el español una sola vez.',
  sin_idioma: 'El reconocimiento de voz de este teléfono no tiene español. Podés usar los botones.',
  permiso: 'Para responder con la voz, la app necesita permiso para usar el micrófono.',
};
