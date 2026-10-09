// Disparadores de la sincronización mientras la app está abierta:
// al montar, al volver a primer plano y al recuperar la conexión.
// También escucha la acción "Ya la tomé" con la app abierta.
import { useEffect } from 'react';
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import * as Notifications from 'expo-notifications';
import { motor } from './index';
import { manejarRespuesta } from './respuestas';

export function useSincronizacion() {
  useEffect(() => {
    const sync = () => motor.sincronizar().catch(() => {});
    sync();

    const appState = AppState.addEventListener('change', (s) => { if (s === 'active') sync(); });

    let conectado = null;
    const netinfo = NetInfo.addEventListener(({ isConnected }) => {
      if (isConnected && conectado === false) sync();
      conectado = isConnected;
    });

    const respuestas = Notifications.addNotificationResponseReceivedListener((r) => {
      manejarRespuesta(r, motor).catch(() => {});
    });

    return () => {
      appState.remove();
      netinfo();
      respuestas.remove();
    };
  }, []);
}
