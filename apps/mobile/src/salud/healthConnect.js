// Adaptador de Health Connect: el ÚNICO archivo que toca el módulo nativo
// (react-native-health-connect). Si hubiera que reemplazarlo, cambia solo esto.
// - Solo Android (regla 7.7); en iOS no se carga el módulo.
// - Permiso mínimo: solo leer presión arterial. No se pide lectura en segundo
//   plano ni de frecuencia cardíaca (decisiones de privacidad de la Fase 6).
import { Linking } from 'react-native';
import { SALUD_DISPONIBLE } from './plataforma';
import { ORIGEN_SAMSUNG } from './lecturas';

export const PERMISO_PRESION = { accessType: 'read', recordType: 'BloodPressure' };
const PAQUETE_HC = 'com.google.android.apps.healthdata';

// Estados que entiende la pantalla
export const DISPONIBILIDAD = {
  NO_SOPORTADO: 'no_soportado', // iOS o Android sin soporte
  NO_INSTALADO: 'no_instalado', // falta instalar o actualizar Health Connect
  SIN_PERMISO: 'sin_permiso',
  LISTO: 'listo',
};

export function createHealthConnect(hc = SALUD_DISPONIBLE ? require('react-native-health-connect') : null) {
  let iniciado = false;

  async function iniciar() {
    if (iniciado) return true;
    iniciado = await hc.initialize();
    return iniciado;
  }

  async function tienePermiso() {
    const otorgados = await hc.getGrantedPermissions();
    return otorgados.some((p) => p.accessType === 'read' && p.recordType === 'BloodPressure');
  }

  return {
    async disponibilidad() {
      if (!hc) return DISPONIBILIDAD.NO_SOPORTADO;
      try {
        const estado = await hc.getSdkStatus();
        if (estado === hc.SdkAvailabilityStatus.SDK_UNAVAILABLE) return DISPONIBILIDAD.NO_SOPORTADO;
        if (estado !== hc.SdkAvailabilityStatus.SDK_AVAILABLE) return DISPONIBILIDAD.NO_INSTALADO;
        if (!(await iniciar())) return DISPONIBILIDAD.NO_INSTALADO;
        return (await tienePermiso()) ? DISPONIBILIDAD.LISTO : DISPONIBILIDAD.SIN_PERMISO;
      } catch {
        return DISPONIBILIDAD.NO_SOPORTADO;
      }
    },

    // Abre el diálogo de Health Connect; devuelve true si quedó otorgado
    async pedirPermiso() {
      if (!hc || !(await iniciar())) return false;
      const otorgados = await hc.requestPermission([PERMISO_PRESION]);
      return otorgados.some((p) => p.accessType === 'read' && p.recordType === 'BloodPressure');
    },

    // Para instalarlo o actualizarlo desde la tienda
    abrirInstalacion() {
      return Linking.openURL(`market://details?id=${PAQUETE_HC}&url=healthconnect%3A%2F%2Fonboarding`)
        .catch(() => Linking.openURL(`https://play.google.com/store/apps/details?id=${PAQUETE_HC}`))
        .catch(() => {});
    },

    // Una página de registros de presión de Samsung Health, en orden ascendente
    async leerPresion({ desde, hasta, pageToken }) {
      await iniciar();
      const { records, pageToken: siguiente } = await hc.readRecords('BloodPressure', {
        timeRangeFilter: { operator: 'between', startTime: desde, endTime: hasta },
        dataOriginFilter: [ORIGEN_SAMSUNG],
        ascendingOrder: true,
        pageSize: 500,
        ...(pageToken && { pageToken }),
      });
      return { registros: records ?? [], pageToken: siguiente || null };
    },
  };
}
