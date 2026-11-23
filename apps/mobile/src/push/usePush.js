// Mientras hay sesión: acusa recibo de los push que llegan, abre el detalle al
// tocarlos y vuelve a registrar el dispositivo si FCM renueva el token.
import { useEffect } from 'react';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { push } from './index';
import { destinoDePush } from './push';
import { motor } from '../sync';
import { manejarRespuesta, rutaDeRespuesta } from '../sync/respuestas';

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

    // La app se abrió desde una notificación estando cerrada. Es el único lugar
    // que lee la "última respuesta", y la limpia para no volver a procesarla en
    // cada apertura: aviso remoto → su detalle; toma local → confirmar o voz.
    Notifications.getLastNotificationResponseAsync()
      .then(async (r) => {
        if (!r) return;
        await Notifications.clearLastNotificationResponseAsync();
        if (destinoDePush(r)) return abrir(r);
        const ruta = rutaDeRespuesta(await manejarRespuesta(r, motor), r);
        if (ruta) router.push(ruta);
      })
      .catch(() => {});

    // Solo si el token cambió: pedir el token vuelve a emitir este mismo aviso
    const tokenNuevo = Notifications.addPushTokenListener((t) => { push.alRenovarToken(t?.data); });

    return () => {
      recibidos.remove();
      tocados.remove();
      tokenNuevo.remove();
    };
  }, [activo]);
}
