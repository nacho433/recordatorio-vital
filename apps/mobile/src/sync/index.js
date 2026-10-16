// Instancias únicas de la capa offline (motor de sync y alarmas locales)
import { AppState } from 'react-native';
import * as Notifications from 'expo-notifications';
import { getDb } from '../db/database';
import { endpoints, session } from '../services';
import { createAlarmas } from './alarmas';
import { createMotor } from './motor';
import { createHealthConnect } from '../salud/healthConnect';
import { SALUD_DISPONIBLE } from '../salud/plataforma';

export const alarmas = createAlarmas(Notifications);

// Health Connect solo en Android (regla 7.7); en iOS el motor no lee lecturas
export const healthConnect = SALUD_DISPONIBLE ? createHealthConnect() : null;

export const motor = createMotor({
  getDb,
  endpoints,
  alarmas,
  getUsuario: () => session.getStoredUser(),
  fuenteLecturas: healthConnect,
  enPrimerPlano: () => AppState.currentState === 'active',
});

// Con la app abierta, las notificaciones también se muestran y suenan
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});
