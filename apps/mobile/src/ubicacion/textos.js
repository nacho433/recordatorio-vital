// Fase 6U.4b: textos de transparencia sobre la ubicación del teléfono, en un
// solo lugar para que digan lo mismo en todas las pantallas
// (docs/fase-6u-ubicacion.md §4 bis y docs/consideraciones-eticas.md).

// Qué hace el permiso por acompañante
export const TEXTO_UBICACION =
  'Si le das permiso a un acompañante, puede pedir dónde está tu teléfono. Siempre te avisamos quién la consultó. '
  + 'El teléfono busca la ubicación solo en ese momento: no te sigue todo el tiempo.';

// Excepción de emergencia (U9): una caída comparte la ubicación con TODOS los
// acompañantes, también con los que no tienen el permiso
export const TEXTO_EMERGENCIA =
  'Si pedís ayuda o el reloj detecta una caída, todos tus acompañantes ven dónde estabas en ese aviso, '
  + 'aunque no les hayas dado este permiso. Es una excepción por emergencia.';

// Mejor esfuerzo, nunca una garantía (para la persona; el detalle técnico está en la documentación)
export const TEXTO_LIMITE =
  'Con la app cerrada, el teléfono hace lo posible por responder, pero puede no lograrlo (sin batería, sin señal o por el ahorro de energía). '
  + 'En ese caso tu acompañante ve la última ubicación conocida, con su hora.';
