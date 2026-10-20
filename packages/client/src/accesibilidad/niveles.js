// Niveles del motor de accesibilidad (Fase 8, docs/fase-8-accesibilidad.md).
// Compartidos por la app (que los aplica) y el panel (que los muestra).
//
// Regla 7.6: tres niveles discretos que solo cambian la PRESENTACIÓN (tamaño de
// letra, contraste, tamaño mínimo de los toques y espacio). Nunca el orden, la
// ubicación ni la presencia de los elementos.
//
// Cada nivel define los valores de las columnas de auth.accessibility_profiles
// (nivel_soporte, escala_fuente, nivel_contraste, densidad) y los tokens de
// presentación que la app usa para armar su tema.

export const NIVELES_ORDEN = ['estandar', 'asistido', 'maximo'];

export const NIVELES = Object.freeze({
  estandar: Object.freeze({
    nivel_soporte: 'estandar', escala_fuente: 1.0, nivel_contraste: 'normal', densidad: 'normal',
    toque_minimo: 56, espaciado: 16,
    nombre: 'Estándar', descripcion: 'Letra grande y botones amplios.',
  }),
  asistido: Object.freeze({
    nivel_soporte: 'asistido', escala_fuente: 1.25, nivel_contraste: 'alto', densidad: 'amplia',
    toque_minimo: 64, espaciado: 20,
    nombre: 'Asistido', descripcion: 'Letra más grande, más contraste y más espacio entre botones.',
  }),
  maximo: Object.freeze({
    nivel_soporte: 'maximo', escala_fuente: 1.5, nivel_contraste: 'alto', densidad: 'amplia',
    toque_minimo: 72, espaciado: 24,
    nombre: 'Máximo', descripcion: 'La letra y los botones más grandes, con el mayor contraste.',
  }),
});

export const esNivel = (n) => NIVELES_ORDEN.includes(n);

// Cuerpo de PUT /accessibility-profile para un nivel: las 4 columnas del nivel
// más ajuste_manual (true si lo eligió la persona o su acompañante a mano).
export function perfilDeNivel(nivel, { ajusteManual = false } = {}) {
  if (!esNivel(nivel)) throw new Error(`Nivel de accesibilidad desconocido: ${nivel}`);
  const { nivel_soporte, escala_fuente, nivel_contraste, densidad } = NIVELES[nivel];
  return { nivel_soporte, escala_fuente, nivel_contraste, densidad, ajuste_manual: ajusteManual };
}

// Nivel de un perfil recibido de auth. Ante un valor desconocido, el estándar.
export function nivelDePerfil(perfil) {
  return esNivel(perfil?.nivel_soporte) ? perfil.nivel_soporte : 'estandar';
}

// El siguiente nivel hacia arriba, o null si ya está en el máximo. El motor
// solo sugiere subir: bajar es siempre decisión de la persona.
export function nivelSiguiente(nivel) {
  const i = NIVELES_ORDEN.indexOf(nivel);
  return i >= 0 && i < NIVELES_ORDEN.length - 1 ? NIVELES_ORDEN[i + 1] : null;
}
