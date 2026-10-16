// Funciones de salud solo en Android en esta fase (regla 7.7 y plan de la
// Fase 6: "todo lo de salud se oculta en iOS"). Un solo lugar para decidirlo.
//
// El botón de ayuda no depende del reloj ni de Health Connect (cola local,
// backend y llamada telefónica), así que funcionaría igual en iOS. Queda solo
// en Android por el alcance del piloto: iOS no se puede probar. Trabajo futuro:
// habilitarlo en iOS es cambiar BOTON_AYUDA_DISPONIBLE a `true` y validarlo en
// un iPhone (docs/fase-6-salud.md, "Decisiones al cerrar la 6.3a").
import { Platform } from 'react-native';

export const SALUD_DISPONIBLE = Platform.OS === 'android';

export const BOTON_AYUDA_DISPONIBLE = Platform.OS === 'android';
