// Mientras hay sesión: acusa recibo de los push que llegan, abre el detalle al
// tocarlos y vuelve a registrar el dispositivo si FCM renueva el token.
import { useEffect } from 'react';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { push } from './index';
import { destinoDePush } from './push';

export function usePush(activo) {
  useEffect(() => {
    if (!activo) return undefined;

    const recibidos = Notifications.addNotificationReceivedListener((n) => { push.acusar(n); });

    const abrir = (respuesta) => {
      const destino = destinoDePush(respuesta);
      if (!destino) return;
      push.acusar(respuesta.notification);
      router.push(destino);
    };
    const tocados = Notifications.addNotificationResponseReceivedListener(abrir);
    // La app se abrió tocando un aviso estando cerrada
    Notifications.getLastNotificationResponseAsync().then((r) => r && abrir(r)).catch(() => {});

    const tokenNuevo = Notifications.addPushTokenListener(() => { push.registrar(); });

    return () => {
      recibidos.remove();
      tocados.remove();
      tokenNuevo.remove();
    };
  }, [activo]);
}
