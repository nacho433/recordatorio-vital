// Instancias únicas de la capa offline (motor de sync y alarmas locales)
import * as Notifications from 'expo-notifications';
import { getDb } from '../db/database';
import { endpoints, session } from '../services';
import { createAlarmas } from './alarmas';
import { createMotor } from './motor';

export const alarmas = createAlarmas(Notifications);

export const motor = createMotor({
  getDb,
  endpoints,
  alarmas,
  getUsuario: () => session.getStoredUser(),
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
