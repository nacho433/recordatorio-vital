import { crearDbDePrueba } from '../../testing/sqlJsDb';
import { createMotor } from '../motor';
import { ApiError } from '@rv/client';
import * as feedRepo from '../../db/feedRepo';
import * as colaRepo from '../../db/colaRepo';
import * as metaRepo from '../../db/metaRepo';

const USUARIO = { id: 'u1', rol: 'adulto_mayor' };
const AHORA = new Date('2026-10-10T10:00:00.000Z');

const item = (id, programado_para, extra = {}) => ({
  id, tipo_origen: 'medicacion', origen_id: 'm1', programado_para, estado: 'pendiente',
  confirmado_en: null, canal_confirmacion: null, detalle: { nombre: 'Enalapril', dosis: '10 mg' }, ...extra,
});

const SIN_RED = () => new ApiError(0, 'NETWORK', 'sin red');

function setup({ feed = [], confirm } = {}) {
  let db;
  const getDb = async () => { db ??= await crearDbDePrueba(); return db; };
  const backend = { feed: [...feed], online: true, confirmadas: [] };
  const endpoints = {
    feed: jest.fn(async () => {
      if (!backend.online) throw SIN_RED();
      return backend.feed;
    }),
    confirm: jest.fn(confirm ?? (async (userId, id, body) => {
      if (!backend.online) throw SIN_RED();
      backend.confirmadas.push({ userId, id, ...body });
      return { id, estado: 'confirmado', canal_confirmacion: body.canal, confirmado_en: body.confirmado_en };
    })),
  };
  const alarmas = { reprogramar: jest.fn(async (filas) => filas.length), cancelar: jest.fn(async () => {}), cancelarTodas: jest.fn(async () => {}) };
  const reloj = { t: AHORA };
  const motor = createMotor({ getDb, endpoints, alarmas, getUsuario: async () => USUARIO, ahora: () => reloj.t, logger: { warn() {} } });
  return { motor, backend, endpoints, alarmas, getDb, reloj };
}

describe('motor de sincronización', () => {
  it('con red: baja el feed, programa alarmas futuras y registra la sync', async () => {
    const { motor, alarmas, getDb } = setup({
      feed: [item('pasada', '2026-10-10T08:00:00.000Z'), item('a', '2026-10-10T11:00:00.000Z'), item('b', '2026-10-10T23:00:00.000Z')],
    });
    const res = await motor.sincronizar();
    expect(res).toMatchObject({ feedActualizado: true, alarmas: 2, error: null });
    expect(alarmas.reprogramar.mock.calls[0][0].map((f) => f.id)).toEqual(['a', 'b']);
    expect(await metaRepo.leer(await getDb(), metaRepo.CLAVES.ULTIMA_SYNC_OK)).toBe(AHORA.toISOString());
  });

  it('pide el feed desde el inicio del día local hasta 48 h adelante', async () => {
    const { motor, endpoints } = setup();
    await motor.sincronizar();
    const { from, to } = endpoints.feed.mock.calls[0][1];
    const desde = new Date(from);
    expect([desde.getHours(), desde.getMinutes()]).toEqual([0, 0]);
    expect(new Date(to).getTime() - AHORA.getTime()).toBe(48 * 3600 * 1000);
  });

  it('sin red: confirma localmente, cancela la alarma y reprograma con lo guardado', async () => {
    const { motor, backend, alarmas, getDb } = setup({ feed: [item('a', '2026-10-10T11:00:00.000Z'), item('b', '2026-10-10T23:00:00.000Z')] });
    await motor.sincronizar();
    backend.online = false;

    expect(await motor.confirmar('a')).toBe(true);
    await motor.sincronizar();

    const db = await getDb();
    expect((await feedRepo.obtener(db, 'a')).estado).toBe('confirmado');
    expect(alarmas.cancelar).toHaveBeenCalledWith('a');
    const [pend] = await colaRepo.pendientes(db);
    expect(pend.instancia_id).toBe('a');
    expect(pend.intentos).toBeGreaterThan(0);
    expect(pend.ultimo_error).toBe('sin conexión');
    // la última reprogramación (sin red) ya no incluye la toma confirmada
    const ultima = alarmas.reprogramar.mock.calls.at(-1)[0].map((f) => f.id);
    expect(ultima).toEqual(['b']);
    // la marca de "última sincronización" no avanza sin red
    expect((await motor.estado()).pendientes).toBe(1);
  });

  it('al volver la red sube la cola con el instante del teléfono', async () => {
    const { motor, backend, getDb } = setup({ feed: [item('a', '2026-10-10T11:00:00.000Z')] });
    await motor.sincronizar();
    backend.online = false;
    await motor.confirmar('a');
    await motor.sincronizar();

    backend.online = true;
    const res = await motor.sincronizar();
    expect(res.subidas).toBe(1);
    expect(backend.confirmadas).toEqual([{ userId: 'u1', id: 'a', canal: 'toque', confirmado_en: AHORA.toISOString() }]);
    expect(await colaRepo.contarPendientes(await getDb())).toBe(0);
  });

  it('un rechazo permanente del backend no se reintenta para siempre', async () => {
    const { motor, getDb } = setup({
      feed: [item('a', '2026-10-10T11:00:00.000Z')],
      confirm: async () => { throw new ApiError(404, 'NOT_FOUND', 'Recordatorio no encontrado'); },
    });
    await motor.sincronizar();
    await motor.confirmar('a');
    const res = await motor.sincronizar();
    expect(res.rechazadas).toBe(1);
    expect(await colaRepo.contarPendientes(await getDb())).toBe(0);
  });

  it('un error del servidor (5xx) se reintenta en la próxima corrida', async () => {
    let falla = true;
    const { motor, getDb } = setup({
      feed: [item('a', '2026-10-10T11:00:00.000Z')],
      confirm: async (u, id, b) => {
        if (falla) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'x');
        return { id, canal_confirmacion: b.canal, confirmado_en: b.confirmado_en };
      },
    });
    await motor.sincronizar();
    await motor.confirmar('a');
    await motor.sincronizar();
    expect(await colaRepo.contarPendientes(await getDb())).toBe(1);
    falla = false;
    await motor.sincronizar();
    expect(await colaRepo.contarPendientes(await getDb())).toBe(0);
  });

  it('confirmar dos veces la misma toma no duplica', async () => {
    const { motor, backend } = setup({ feed: [item('a', '2026-10-10T11:00:00.000Z')] });
    await motor.sincronizar();
    backend.online = false;
    expect(await motor.confirmar('a')).toBe(true);
    expect(await motor.confirmar('a')).toBe(false);
  });

  it('una sola corrida a la vez', async () => {
    const { motor, endpoints } = setup();
    await Promise.all([motor.sincronizar(), motor.sincronizar(), motor.sincronizar()]);
    expect(endpoints.feed).toHaveBeenCalledTimes(1);
  });

  it('borrarTodo deja el teléfono limpio para otra persona', async () => {
    const { motor, alarmas, getDb } = setup({ feed: [item('a', '2026-10-10T11:00:00.000Z')] });
    await motor.sincronizar();
    await motor.confirmar('a');
    await motor.borrarTodo();
    const db = await getDb();
    expect(await db.getFirstAsync('SELECT COUNT(*) AS n FROM feed_cache')).toEqual({ n: 0 });
    expect(await colaRepo.contarPendientes(db)).toBe(0);
    expect(alarmas.cancelarTodas).toHaveBeenCalled();
  });

  it('para un cuidador solo concilia su nivel de accesibilidad (no tiene tomas propias)', async () => {
    const { endpoints, getDb, alarmas } = setup();
    endpoints.perfilAccesibilidad = jest.fn(async () => ({ nivel_soporte: 'asistido', ajuste_manual: true, updated_at: 'v1' }));
    const motor = createMotor({ getDb, endpoints, alarmas, getUsuario: async () => ({ id: 'c1', rol: 'cuidador' }), logger: { warn() {} } });
    expect(await motor.sincronizar()).toEqual({ omitido: true });
    expect(endpoints.feed).not.toHaveBeenCalled();
    expect((await motor.perfilAccesibilidad()).nivel).toBe('asistido'); // el acompañante también usa la app con su nivel
  });
});

describe('trabajo nuevo durante una sincronización', () => {
  it('una confirmación hecha mientras corre una sync se sube en la misma espera', async () => {
    const { motor, backend, endpoints, getDb } = setup({ feed: [item('a', '2026-10-10T11:00:00.000Z'), item('b', '2026-10-10T23:00:00.000Z')] });
    await motor.sincronizar();

    // La próxima bajada del feed queda "en curso" hasta que la soltemos
    let soltar;
    const enCurso = new Promise((r) => { soltar = r; });
    endpoints.feed.mockImplementationOnce(async () => { await enCurso; return backend.feed; });

    const sync = motor.sincronizar(); // ya leyó la cola (vacía) y está bajando el feed
    await new Promise((r) => setTimeout(r, 0));
    await motor.confirmar('b'); // trabajo nuevo durante la corrida
    soltar();
    await sync;

    expect(backend.confirmadas.map((c) => c.id)).toEqual(['b']);
    expect(await colaRepo.contarPendientes(await getDb())).toBe(0);
  });

  it('pedidos sin trabajo nuevo se combinan en una sola corrida', async () => {
    const { motor, endpoints } = setup();
    await Promise.all([motor.sincronizar(), motor.sincronizar(), motor.sincronizar()]);
    expect(endpoints.feed).toHaveBeenCalledTimes(1);
  });
});

// "Ya la tomé" tocado en la alarma nativa con la app cerrada (docs/fase-3-alarma-nativa.md)
describe('motor: confirmaciones de la alarma nativa', () => {
  it('las registra con su hora real, las sube como toque y recién después las borra del lado nativo', async () => {
    const { motor, backend, alarmas, getDb } = setup({ feed: [item('a', '2026-10-10T09:30:00.000Z')] });
    await motor.sincronizar();
    const nativas = [{ instanciaId: 'a', confirmadoEn: '2026-10-10T09:41:00.000Z' }];
    alarmas.confirmacionesPendientes = jest.fn(async () => [...nativas]);
    alarmas.borrarConfirmacion = jest.fn(async (id) => {
      // se borra DESPUÉS de quedar en la cola local
      expect((await colaRepo.pendientes(await getDb())).map((c) => c.instancia_id)).toContain(id);
      nativas.length = 0;
    });

    const res = await motor.sincronizar();

    expect(res.confirmadasEnAlarma).toBe(1);
    expect(backend.confirmadas).toEqual([expect.objectContaining({ id: 'a', canal: 'toque', confirmado_en: '2026-10-10T09:41:00.000Z' })]);
    expect(alarmas.borrarConfirmacion).toHaveBeenCalledWith('a');
  });

  it('sin red queda en la cola local y no se pierde', async () => {
    const { motor, backend, alarmas, getDb } = setup({ feed: [item('a', '2026-10-10T09:30:00.000Z')] });
    await motor.sincronizar();
    backend.online = false;
    alarmas.confirmacionesPendientes = jest.fn(async () => [{ instanciaId: 'a', confirmadoEn: '2026-10-10T09:41:00.000Z' }]);
    alarmas.borrarConfirmacion = jest.fn(async () => {});
    await motor.sincronizar();
    const [pend] = await colaRepo.pendientes(await getDb());
    expect(pend).toMatchObject({ instancia_id: 'a', canal: 'toque', confirmado_en: '2026-10-10T09:41:00.000Z' });
  });
});
