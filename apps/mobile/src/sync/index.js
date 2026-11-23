// Instancias únicas de la capa offline (motor de sync y alarmas locales)
import * as Crypto from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import { getDb } from '../db/database';
import { endpoints, session } from '../services';
import { createAlarmas } from './alarmas';
import { alarmasNativas } from '../../modules/rv-alarmas';
import { createMotor } from './motor';
import { reloj } from '../../modules/rv-reloj';
import { samsungSalud } from '../../modules/rv-samsung-salud';
import { API_URL } from '../config';
import { posicionParaPedido } from '../salud/ubicacion';

// Tomas y controles de presión con la alarma nativa (null en iOS: notificaciones)
export const alarmas = createAlarmas(Notifications, alarmasNativas);

export const motor = createMotor({
  getDb,
  endpoints,
  alarmas,
  getUsuario: () => session.getStoredUser(),
  // id_origen de cada lectura de presión: UUID del generador seguro del sistema
  generarId: () => Crypto.randomUUID(),
  // pulsos y caídas del reloj (Data Layer y envío nativo); null en iOS
  reloj,
  // presión del Galaxy Watch desde Samsung Health (6R.5b); null en iOS
  samsung: samsungSalud,
  apiUrl: API_URL,
  // última ubicación conocida en el sync, solo si alguien tiene el permiso (6U.4b)
  ubicacion: { posicion: () => posicionParaPedido({ esperaMaxMs: 10000 }) },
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
