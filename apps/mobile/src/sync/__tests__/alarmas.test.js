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

  it('el aviso local de una cita usa el texto calculado ("en 30 minutos (hh:mm) — lugar")', async () => {
    const N = fakeNotifications();
    await createAlarmas(N).reprogramar([fila('c1', { tipo_origen: 'cita', titulo: 'Cardiólogo — lun 23/11 22:08', aviso: 'Cardiólogo en 30 minutos (22:08) — Hospital.' })]);
    expect(N.programadas.get(idAlarma('c1')).content).toMatchObject({ title: 'Recordatorio de cita', body: 'Cardiólogo en 30 minutos (22:08) — Hospital.' });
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

// Alarma nativa (docs/fase-3-alarma-nativa.md): tomas y controles al módulo
// rv-alarmas; las citas siguen como notificación
describe('alarmas con el módulo nativo', () => {
  function fakeNativas() {
    return {
      programar: jest.fn(async (l) => l.length),
      cancelar: jest.fn(async () => {}),
      cancelarTodas: jest.fn(async () => {}),
      confirmacionesPendientes: jest.fn(async () => [{ instanciaId: 'a', confirmadoEn: '2026-10-10T23:01:00.000Z' }]),
      borrarConfirmacion: jest.fn(async () => {}),
    };
  }

  it('las tomas y los controles van a la alarma nativa; las citas, a notificación', async () => {
    const N = fakeNotifications();
    const nat = fakeNativas();
    await createAlarmas(N, nat).reprogramar([
      fila('a'),
      fila('m1', { tipo_origen: 'medicion_presion', titulo: 'Presión' }),
      fila('c1', { tipo_origen: 'cita', titulo: 'Cardiólogo' }),
    ]);
    expect(nat.programar).toHaveBeenCalledWith([
      { id: 'a', tipo: 'medicacion', titulo: 'Enalapril 10 mg', programadaMs: Date.parse('2026-10-10T23:00:00.000Z') },
      { id: 'm1', tipo: 'medicion_presion', titulo: 'Presión', programadaMs: Date.parse('2026-10-10T23:00:00.000Z') },
    ]);
    expect([...N.programadas.keys()]).toEqual([idAlarma('c1')]);
  });

  it('cancelar y cancelarTodas también llegan a la alarma nativa', async () => {
    const nat = fakeNativas();
    const alarmas = createAlarmas(fakeNotifications(), nat);
    await alarmas.cancelar('a');
    await alarmas.cancelarTodas();
    expect(nat.cancelar).toHaveBeenCalledWith('a');
    expect(nat.cancelarTodas).toHaveBeenCalled();
  });

  it('expone las confirmaciones hechas en la alarma; sin módulo, ninguna', async () => {
    const nat = fakeNativas();
    expect(await createAlarmas(fakeNotifications(), nat).confirmacionesPendientes()).toHaveLength(1);
    expect(await createAlarmas(fakeNotifications()).confirmacionesPendientes()).toEqual([]);
  });
});
