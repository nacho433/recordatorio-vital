// Funciones de salud solo en Android en esta fase (regla 7.7 y plan de la
// Fase 6: "todo lo de salud se oculta en iOS"). Un solo lugar para decidirlo.
import { Platform } from 'react-native';

export const SALUD_DISPONIBLE = Platform.OS === 'android';
