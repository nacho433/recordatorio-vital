// Adaptador del reloj para el motor de sync (Fase 6R.2b). null donde el módulo
// nativo no existe (iOS, Expo Go, tests): el motor saltea el paso del reloj.
import { requireOptionalNativeModule } from 'expo';

const nativo = requireOptionalNativeModule('RvReloj');

export const reloj = nativo
  ? {
      pulsosPendientes: () => nativo.pulsosPendientes(),
      confirmarPulso: (uri) => nativo.confirmarPulso(uri),
    }
  : null;
