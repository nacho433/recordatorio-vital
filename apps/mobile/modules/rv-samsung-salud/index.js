// Adaptador de Samsung Health para el motor de sync (Fase 6R.5b): lee la
// presión que midió el Galaxy Watch con Samsung Health Monitor, con el Samsung
// Health Data SDK. null donde el módulo nativo no existe (iOS, Expo Go, tests):
// el motor lo saltea y queda la carga manual, que es la base (regla 7.5).
import { requireOptionalNativeModule } from 'expo';

const nativo = requireOptionalNativeModule('RvSamsungSalud');

// Estados posibles de estado(): ver ESTADOS en android/.../Medicion.kt
export const samsungSalud = nativo
  ? {
      estado: () => nativo.estado(),
      // Muestra la pantalla de permiso de Samsung Health: solo LECTURA de presión
      pedirPermiso: () => nativo.pedirPermiso(),
      // [{ uid, sistolica, diastolica, pulso, medido_en }] desde el instante ISO dado,
      // solo las que escribió Samsung Health Monitor
      leerPresion: (desdeIso) => nativo.leerPresion(desdeIso),
    }
  : null;
