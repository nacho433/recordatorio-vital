import { createAlarmas, idAlarma, CATEGORIA_TOMA, ACCION_CONFIRMAR, ACCION_VOZ, CANALES } from '../alarmas';

// Doble de expo-notifications que guarda lo programado en memoria
function fakeNotifications() {
  const programadas = new Map();
  return {
    programadas,
    AndroidImportance: { HIGH: 4, MAX: 5 },
    SchedulableTriggerInputTypes: { DATE: 'date' },
    canales: {},
    categorias: {},
    setNotificationChannelAsync: jest.fn(async (id, c) => { programadas; }),
    setNotificationCategoryAsync: jest.fn(async () => {}),
    getAllScheduledNotificationsAsync: jest.fn(async () => [...programadas.values()]),
    cancelScheduledNotificationAsync: jest.fn(async (id) => { programadas.delete(id); }),
    dismissNotificationAsync: jest.fn(async () => {}),
    scheduleNotificationAsync: jest.fn(async (req) => { programadas.set(req.identifier, req); return req.identifier; }),
  };
}

const fila = (id, extra = {}) => ({
  id, tipo_origen: 'medicacion', titulo: 'Enalapril 10 mg', programado_para: '2026-10-10T23:00:00.000Z', ...extra,
});

describe('alarmas locales', () => {
  it('configura canales y la acción "Ya la tomé" sin abrir la app', async () => {
    const N = fakeNotifications();
    await createAlarmas(N).configurar();
    expect(N.setNotificationChannelAsync.mock.calls.map((c) => c[0])).toEqual([CANALES.RECORDATORIOS, CANALES.ALERTAS, CANALES.EMERGENCIAS]);
    expect(N.setNotificationChannelAsync.mock.calls[2][1].importance).toBe(5);
    expect(N.setNotificationCategoryAsync).toHaveBeenCalledWith(CATEGORIA_TOMA, [
      expect.objectContaining({ identifier: ACCION_CONFIRMAR, buttonTitle: 'Ya la tomé', options: { opensAppToForeground: false } }),
      // la voz necesita la app abierta para escuchar
      expect.objectContaining({ identifier: ACCION_VOZ, buttonTitle: 'Responder con la voz', options: { opensAppToForeground: true } }),
    ]);
  });

  it('programa cada toma a su hora, con la acción de confirmar', async () => {
    const N = fakeNotifications();
    await createAlarmas(N).reprogramar([fila('a'), fila('c1', { tipo_origen: 'cita', titulo: 'Cardiólogo' })]);
    const toma = N.programadas.get(idAlarma('a'));
    expect(toma.trigger).toEqual({ type: 'date', date: new Date('2026-10-10T23:00:00.000Z'), channelId: CANALES.RECORDATORIOS });
    expect(toma.content).toMatchObject({ title: 'Hora de tu remedio', body: 'Enalapril 10 mg', categoryIdentifier: CATEGORIA_TOMA, data: { instanciaId: 'a' } });
    const cita = N.programadas.get(idAlarma('c1'));
    expect(cita.content.title).toBe('Recordatorio de cita');
    expect(cita.content.categoryIdentifier).toBeUndefined();
  });

  it('reprogramar no duplica y quita lo que ya no corresponde', async () => {
    const N = fakeNotifications();
    N.programadas.set('otra-app', { identifier: 'otra-app' });
    const alarmas = createAlarmas(N);
    await alarmas.reprogramar([fila('a'), fila('b')]);
    await alarmas.reprogramar([fila('a'), fila('b')]);
    await alarmas.reprogramar([fila('b')]);
    expect([...N.programadas.keys()].sort()).toEqual(['otra-app', idAlarma('b')]);
  });

  it('cancelar quita la alarma y la notificación visible', async () => {
    const N = fakeNotifications();
    const alarmas = createAlarmas(N);
    await alarmas.reprogramar([fila('a')]);
    await alarmas.cancelar('a');
    expect(N.programadas.size).toBe(0);
    expect(N.dismissNotificationAsync).toHaveBeenCalledWith(idAlarma('a'));
  });
});
