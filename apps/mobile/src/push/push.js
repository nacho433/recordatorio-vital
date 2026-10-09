// Notificaciones push remotas (FCM): registro del dispositivo, acuse de recibo
// y navegación al tocar un aviso. Las dependencias se inyectan para testear.
const KEY_DEVICE = 'rv.deviceTokenId';

export function createPush({ Notifications, endpoints, secureStore, logger = console }) {
  // Registra el token FCM del teléfono en el backend (notifications/device-tokens).
  // Sin google-services.json o sin Google Play Services no hay token: la app
  // sigue funcionando y los recordatorios locales no se ven afectados.
  async function registrar() {
    try {
      // type indica el servicio del token: 'android' (FCM) o 'ios' (APNs)
      const { type, data: token } = await Notifications.getDevicePushTokenAsync();
      const plataforma = type === 'ios' ? 'ios' : 'android';
      const dispositivo = await endpoints.registerDevice(plataforma, token);
      await secureStore.setItemAsync(KEY_DEVICE, dispositivo.id);
      return dispositivo.id;
    } catch (err) {
      logger.warn?.('[push] no se pudo registrar el dispositivo:', err.message);
      return null;
    }
  }

  // Al cerrar sesión: este teléfono deja de recibir avisos de esa persona
  async function desregistrar() {
    const id = await secureStore.getItemAsync(KEY_DEVICE);
    if (!id) return;
    try {
      await endpoints.deactivateDevice(id);
    } catch {
      // sin red: el backend lo desactivará cuando FCM rechace el token
    }
    await secureStore.deleteItemAsync(KEY_DEVICE);
  }

  // Acuse de recibo: el aviso pasa de 'enviado' a 'entregado'
  async function acusar(notification) {
    const id = notification?.request?.content?.data?.notification_id;
    if (!id) return false;
    try {
      await endpoints.ackNotification(id);
      return true;
    } catch {
      return false;
    }
  }

  return { registrar, desregistrar, acusar };
}

// Destino al tocar un push remoto (los recordatorios locales no tienen notification_id)
export function destinoDePush(respuesta) {
  const content = respuesta?.notification?.request?.content;
  const data = content?.data;
  if (!data?.notification_id) return null;
  return {
    pathname: '/alerta',
    params: {
      titulo: content.title ?? '',
      cuerpo: content.body ?? '',
      condicion: data.condicion ?? '',
      adulto_id: data.adulto_id ?? '',
    },
  };
}
