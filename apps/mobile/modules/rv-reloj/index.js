// Adaptador del reloj para el motor de sync (Fases 6R.2b y 6R.4b). null donde
// el módulo nativo no existe (iOS, Expo Go, tests): el motor saltea el reloj.
import { requireOptionalNativeModule } from 'expo';

const nativo = requireOptionalNativeModule('RvReloj');

export const reloj = nativo
  ? {
      // Pulso (6R.2b)
      pulsosPendientes: () => nativo.pulsosPendientes(),
      confirmarPulso: (uri) => nativo.confirmarPulso(uri),
      // Caídas: respaldo de JS al abrir la app (6R.4b)
      caidasPendientes: () => nativo.caidasPendientes(),
      confirmarCaida: (uri) => nativo.confirmarCaida(uri),
      // Token de caídas y acompañantes, en el almacenamiento seguro nativo
      guardarCredencial: (token, venceEn, apiUrl) => nativo.guardarCredencial(token, venceEn, apiUrl),
      credencialVenceEn: () => nativo.credencialVenceEn(),
      guardarAcompanantes: (lista) => nativo.guardarAcompanantes(lista),
      borrarCredencial: () => nativo.borrarCredencial(),
      avisoLocalPermitido: () => nativo.avisoLocalPermitido(),
    }
  : null;
