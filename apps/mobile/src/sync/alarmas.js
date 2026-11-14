// Alarmas locales: cada toma o aviso de cita futuro se programa como una
// notificación en el propio teléfono, así suena aunque no haya conexión
// (regla 7.2). El identificador es fijo por instancia (rv-<id>): reprogramar
// nunca duplica.
//
// Canales de Android:
// - recordatorios: tomas, citas y controles de presión (importancia alta)
// - alertas: avisos push al cuidador (importancia alta)
// - emergencias: caídas (importancia máxima)

export const CANALES = { RECORDATORIOS: 'recordatorios', ALERTAS: 'alertas', EMERGENCIAS: 'emergencias' };
export const CATEGORIA_TOMA = 'toma';
export const ACCION_CONFIRMAR = 'confirmar';
export const ACCION_VOZ = 'responder_voz';
const PREFIJO = 'rv-';

export const idAlarma = (instanciaId) => `${PREFIJO}${instanciaId}`;

// Texto de la notificación según el tipo. El control de presión (6R.6b) no
// lleva "Ya la tomé" (es solo para remedios): al tocarlo se abre la guía.
export function textoDeAlarma(fila) {
  if (fila.tipo_origen === 'medicacion') return { title: 'Hora de tu remedio', body: fila.titulo ?? '' };
  if (fila.tipo_origen === 'medicion_presion') {
    return { title: 'Es hora de tomarte la presión', body: 'Tocá para ver cómo prepararte.' };
  }
  return { title: 'Recordatorio de cita', body: fila.titulo ?? '' };
}

export function createAlarmas(Notifications) {
  async function configurar() {
    const { AndroidImportance } = Notifications;
    await Notifications.setNotificationChannelAsync(CANALES.RECORDATORIOS, {
      name: 'Recordatorios de remedios y citas',
      importance: AndroidImportance.HIGH,
      vibrationPattern: [0, 400, 200, 400],
    });
    await Notifications.setNotificationChannelAsync(CANALES.ALERTAS, {
      name: 'Avisos de las personas que acompañás',
      importance: AndroidImportance.HIGH,
    });
    await Notifications.setNotificationChannelAsync(CANALES.EMERGENCIAS, {
      name: 'Emergencias (posibles caídas)',
      importance: AndroidImportance.MAX,
      vibrationPattern: [0, 800, 300, 800, 300, 800],
    });
    // "Ya la tomé" confirma sin abrir la app; "Responder con la voz" la abre
    await Notifications.setNotificationCategoryAsync(CATEGORIA_TOMA, [
      { identifier: ACCION_CONFIRMAR, buttonTitle: 'Ya la tomé', options: { opensAppToForeground: false } },
      { identifier: ACCION_VOZ, buttonTitle: 'Responder con la voz', options: { opensAppToForeground: true } },
    ]);
  }

  async function cancelarNuestras() {
    const programadas = await Notifications.getAllScheduledNotificationsAsync();
    for (const n of programadas) {
      if (n.identifier?.startsWith(PREFIJO)) await Notifications.cancelScheduledNotificationAsync(n.identifier);
    }
  }

  // Reemplaza todas las alarmas por las de las filas recibidas (ya filtradas:
  // futuras y sin resolver)
  async function reprogramar(filas) {
    await cancelarNuestras();
    for (const f of filas) {
      const esToma = f.tipo_origen === 'medicacion';
      const { title, body } = textoDeAlarma(f);
      await Notifications.scheduleNotificationAsync({
        identifier: idAlarma(f.id),
        content: {
          title,
          body,
          data: { instanciaId: f.id, tipo_origen: f.tipo_origen },
          sound: 'default',
          ...(esToma && { categoryIdentifier: CATEGORIA_TOMA }),
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(f.programado_para),
          channelId: CANALES.RECORDATORIOS,
        },
      });
    }
    return filas.length;
  }

  // Tras confirmar: no debe sonar ni quedar a la vista
  async function cancelar(instanciaId) {
    const id = idAlarma(instanciaId);
    await Notifications.cancelScheduledNotificationAsync(id);
    await Notifications.dismissNotificationAsync(id).catch(() => {});
  }

  return { configurar, reprogramar, cancelar, cancelarTodas: cancelarNuestras };
}
