// Alcance por plataforma (regla 7.7). La carga manual de presión (6R.1) es
// independiente de plataforma: no se decide acá. Un solo lugar para decidirlo.
//
// El botón de ayuda no depende del reloj (cola local,
// backend y llamada telefónica), así que funcionaría igual en iOS. Queda solo
// en Android por el alcance del piloto: iOS no se puede probar. Trabajo futuro:
// habilitarlo en iOS es cambiar BOTON_AYUDA_DISPONIBLE a `true` y validarlo en
// un iPhone (docs/fase-6-salud.md, "Decisiones al cerrar la 6.3a").
import { Platform } from 'react-native';

export const BOTON_AYUDA_DISPONIBLE = Platform.OS === 'android';
