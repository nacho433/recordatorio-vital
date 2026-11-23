// Adaptador de la alarma nativa (docs/fase-3-alarma-nativa.md). null donde el
// módulo nativo no existe (iOS, Expo Go, tests): la app usa las notificaciones de
// expo-notifications, como antes.
import { requireOptionalNativeModule } from 'expo';

const nativo = requireOptionalNativeModule('RvAlarmas');

export const alarmasNativas = nativo
  ? {
      programar: (lista) => nativo.programar(lista),
      cancelar: (id) => nativo.cancelar(id),
      cancelarTodas: () => nativo.cancelarTodas(),
      confirmacionesPendientes: () => nativo.confirmacionesPendientes(),
      borrarConfirmacion: (id) => nativo.borrarConfirmacion(id),
      pantallaCompletaPermitida: () => nativo.pantallaCompletaPermitida(),
      abrirAjustePantallaCompleta: () => nativo.abrirAjustePantallaCompleta(),
    }
  : null;
