// Carga manual de presión (Fase 6R.1b): cola local v5, motor y pantalla.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { crearDbDePrueba } from '../../testing/sqlJsDb';
import { MIGRACIONES, migrar } from '../../db/schema';
import * as caidasRepo from '../../db/caidasRepo';
import * as colaRepo from '../../db/colaRepo';
import * as lecturasRepo from '../../db/lecturasRepo';
import * as metricasVozRepo from '../../db/metricasVozRepo';
import { createMotor } from '../../sync/motor';
import { ApiError } from '@rv/client';
import { FormularioPresion } from '../FormularioPresion';

const AHORA = new Date('2026-11-08T12:00:00.000Z');
const SIN_RED = () => new ApiError(0, 'NETWORK', 'sin red');
const OK = { sistolica: '135', diastolica: '85', frecuencia_cardiaca: '72' };

describe('migración local v4 → v5', () => {
  it('un teléfono con la base de la Fase 8 suma lecturas_pendientes sin perder datos', async () => {
    const db = await crearDbDePrueba({ sinMigrar: true });
    for (let i = 0; i < 4; i++) await db.execAsync(MIGRACIONES[i]);
    await db.execAsync('PRAGMA user_version = 4');
    await caidasRepo.encolar(db, { detectado_en: 'x', creado_en: 'x' });

    await migrar(db);

    expect((await db.getFirstAsync('PRAGMA user_version')).user_version).toBe(MIGRACIONES.length);
    expect(await caidasRepo.contarPendientes(db)).toBe(1);
    expect(await lecturasRepo.contarPendientes(db)).toBe(0);
  });

  it('lecturas_pendientes tiene exactamente las columnas definidas por Ignacio', async () => {
    const db = await crearDbDePrueba();
    const cols = (await db.getAllAsync('PRAGMA table_info(lecturas_pendientes)')).map((c) => [c.name, c.type, c.notnull, c.dflt_value]);
    expect(cols).toEqual([
      ['id', 'INTEGER', 0, null],
      ['id_origen', 'TEXT', 1, null],
      ['fuente', 'TEXT', 1, null],
      ['sistolica', 'INTEGER', 0, null],
      ['diastolica', 'INTEGER', 0, null],
      ['frecuencia_cardiaca', 'INTEGER', 0, null],
      ['medido_en', 'TEXT', 1, null],
      ['sincronizado', 'INTEGER', 1, '0'],
      ['intentos_sync', 'INTEGER', 1, '0'],
      ['ultimo_error', 'TEXT', 0, null],
      ['creado_en', 'TEXT', 1, null],
    ]);
    expect((await db.getAllAsync('PRAGMA index_list(lecturas_pendientes)')).map((i) => i.name)).toContain('idx_lecturas_pend_sync');
  });

  it('los CHECK de fuente y de contenido, y el id_origen único, rigen en el teléfono', async () => {
    const db = await crearDbDePrueba();
    const fila = (cambio = {}) => lecturasRepo.encolar(db, {
      id_origen: `id-${Math.random()}`, fuente: 'carga_manual', sistolica: 120, diastolica: 80, medido_en: 'x', creado_en: 'x', ...cambio,
    });
    await fila({ sistolica: null, diastolica: null, frecuencia_cardiaca: 70, fuente: 'reloj_wear_os' }); // solo pulso: vale
    await expect(fila({ fuente: 'health_connect_samsung' })).rejects.toThrow(/CHECK/);
    await expect(fila({ sistolica: null, diastolica: null })).rejects.toThrow(/CHECK/);
    await expect(fila({ diastolica: null })).rejects.toThrow(/CHECK/); // presión a medias sin pulso
    await fila({ id_origen: 'repetido' });
    await expect(fila({ id_origen: 'repetido' })).rejects.toThrow(/UNIQUE/);
  });
});

function setup({ online = true, registrarLecturas } = {}) {
  let db;
  const getDb = async () => { db ??= await crearDbDePrueba(); return db; };
  const backend = { online, recibidas: [], llamadas: [] };
  const anotar = (nombre, fn) => async (...args) => { backend.llamadas.push(nombre); return fn(...args); };
  let n = 0;
  const generarId = jest.fn(() => `uuid-${(n += 1)}`);
  const endpoints = {
    registrarLecturas: jest.fn(anotar('lectura', registrarLecturas ?? (async (lote) => {
      if (!backend.online) throw SIN_RED();
      backend.recibidas.push(...lote);
      return { recibidas: lote.length, nuevas: lote.length, repetidas: 0 };
    }))),
    registrarCaida: jest.fn(anotar('caida', async () => { if (!backend.online) throw SIN_RED(); return {}; })),
    confirm: jest.fn(anotar('confirmacion', async (u, id, body) => {
      if (!backend.online) throw SIN_RED();
      return { id, canal_confirmacion: body.canal, confirmado_en: body.confirmado_en };
    })),
    registrarInteraccionVoz: jest.fn(anotar('voz', async () => { if (!backend.online) throw SIN_RED(); })),
    feed: jest.fn(anotar('feed', async () => { if (!backend.online) throw SIN_RED(); return []; })),
    relationships: jest.fn(async () => []),
  };
  const motor = createMotor({
    getDb, endpoints, generarId,
    alarmas: { reprogramar: async () => 0, cancelar: async () => {}, cancelarTodas: async () => {} },
    getUsuario: async () => ({ id: 'u1', rol: 'adulto_mayor' }),
    ahora: () => AHORA,
    logger: { warn() {} },
  });
  return { motor, backend, endpoints, getDb, generarId };
}

describe('carga manual en el motor', () => {
  it('un formulario inválido no se encola y devuelve los errores ("Revisá…")', async () => {
    const { motor, getDb, generarId } = setup();
    const r = await motor.cargarPresion({ ...OK, sistolica: '80', diastolica: '90' });
    expect(r.errores.diastolica).toMatch(/^Revisá/);
    expect(await lecturasRepo.contarPendientes(await getDb())).toBe(0);
    expect(generarId).not.toHaveBeenCalled();
  });

  it('con red: se encola con un UUID, se sube con fuente carga_manual y la fila se borra', async () => {
    const { motor, backend, getDb } = setup();
    expect(await motor.cargarPresion(OK)).toEqual({ encolada: true });
    await motor.sincronizar();
    expect(backend.recibidas).toEqual([{
      id_origen: 'uuid-1', fuente: 'carga_manual', sistolica: 135, diastolica: 85, frecuencia_cardiaca: 72, medido_en: AHORA.toISOString(),
    }]);
    // privacidad: confirmada por el servidor, no queda en el teléfono
    expect(await (await getDb()).getAllAsync('SELECT * FROM lecturas_pendientes')).toEqual([]);
  });

  it('sin red: queda en la cola, y cada reintento reenvía el MISMO id_origen', async () => {
    const intentos = [];
    let online = false;
    const { motor, getDb, generarId } = setup({
      registrarLecturas: async (lote) => {
        intentos.push(lote[0].id_origen);
        if (!online) throw SIN_RED();
        return { recibidas: 1, nuevas: 1, repetidas: 0 };
      },
    });
    await motor.cargarPresion(OK);
    await motor.sincronizar();
    await motor.sincronizar();
    const [pend] = await lecturasRepo.pendientes(await getDb());
    expect(pend).toMatchObject({ id_origen: 'uuid-1', intentos_sync: 2, ultimo_error: 'sin conexión' });
    expect((await motor.estado()).lecturasPendientes).toBe(1);

    online = true;
    await motor.sincronizar();
    expect(intentos).toEqual(['uuid-1', 'uuid-1', 'uuid-1']);
    expect(generarId).toHaveBeenCalledTimes(1); // se generó una sola vez, al crear la lectura
    expect(await lecturasRepo.contarPendientes(await getDb())).toBe(0);
  });

  it('un error del servidor (503) no es permanente: la fila queda para reintentar', async () => {
    const { motor, getDb } = setup({ registrarLecturas: async () => { throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'x'); } });
    await motor.cargarPresion(OK);
    await motor.sincronizar();
    expect(await lecturasRepo.contarPendientes(await getDb())).toBe(1);
  });

  it('un rechazo permanente (400) borra la fila: no traba la cola ni queda el dato en el teléfono', async () => {
    const { motor, getDb } = setup({ registrarLecturas: async () => { throw new ApiError(400, 'VALIDATION_ERROR', 'x'); } });
    await motor.cargarPresion(OK);
    await motor.cargarPresion({ ...OK, sistolica: '128' });
    const res = await motor.sincronizar();
    expect(await (await getDb()).getAllAsync('SELECT * FROM lecturas_pendientes')).toEqual([]);
    expect(res.error).toBeNull();
  });

  it('prioridad: caídas, confirmaciones y voz antes que las lecturas', async () => {
    const { motor, backend, getDb } = setup({ online: false });
    const db = await getDb();
    await motor.cargarPresion(OK);
    await colaRepo.encolar(db, { instancia_id: 'i1', confirmado_en: 'x', creado_en: 'x' });
    await metricasVozRepo.encolar(db, { intencion: 'confirmar', exito: true, intentos: 1, reconocido_en: 'x', creado_en: 'x' });
    await caidasRepo.encolar(db, { detectado_en: AHORA.toISOString(), creado_en: AHORA.toISOString() });
    // cargarPresion dispara un sync en segundo plano (sin red): se espera a que
    // termine, así la corrida de abajo es una nueva y con red
    await motor.sincronizar();

    backend.online = true;
    backend.llamadas.length = 0;
    await motor.sincronizar();
    expect(backend.llamadas).toEqual(['caida', 'confirmacion', 'voz', 'lectura', 'feed']);
  });

  it('cerrar sesión borra las lecturas pendientes', async () => {
    const { motor, getDb } = setup({ online: false });
    await motor.cargarPresion(OK);
    await motor.borrarTodo();
    expect(await lecturasRepo.contarPendientes(await getDb())).toBe(0);
  });
});

describe('pantalla "Mi presión"', () => {
  const textos = (json) => JSON.stringify(json);

  it('pide revisar el número y no avanza si hay errores', () => {
    const onGuardar = jest.fn();
    render(<FormularioPresion onGuardar={onGuardar} onVolver={jest.fn()} />);
    fireEvent.changeText(screen.getByLabelText('Máxima'), '80');
    fireEvent.changeText(screen.getByLabelText('Mínima'), '90');
    fireEvent.press(screen.getByRole('button', { name: 'Seguir' }));
    expect(screen.getByText('Revisá los números: la máxima tiene que ser mayor que la mínima.')).toBeTruthy();
    expect(screen.queryByText(/Vas a guardar/)).toBeNull();
    expect(onGuardar).not.toHaveBeenCalled();
  });

  it('muestra lo que se va a guardar, deja corregir y guarda', async () => {
    const onGuardar = jest.fn(async () => ({ encolada: true }));
    render(<FormularioPresion onGuardar={onGuardar} onVolver={jest.fn()} />);
    fireEvent.changeText(screen.getByLabelText('Máxima'), '135');
    fireEvent.changeText(screen.getByLabelText('Mínima'), '85');
    fireEvent.press(screen.getByRole('button', { name: 'Seguir' }));
    expect(screen.getByText('Vas a guardar: máxima 135, mínima 85. ¿Está bien?')).toBeTruthy();

    fireEvent.press(screen.getByRole('button', { name: 'Corregir' }));
    fireEvent.changeText(screen.getByLabelText('Pulso (opcional)'), '72');
    fireEvent.press(screen.getByRole('button', { name: 'Seguir' }));
    expect(screen.getByText('Vas a guardar: máxima 135, mínima 85, pulso 72. ¿Está bien?')).toBeTruthy();

    fireEvent.press(screen.getByRole('button', { name: 'Sí, guardar' }));
    await waitFor(() => expect(screen.getByText(/Listo, quedó guardada/)).toBeTruthy());
    expect(onGuardar).toHaveBeenCalledWith({ sistolica: '135', diastolica: '85', frecuencia_cardiaca: '72' }, { corrigio: true });
  });

  it('sin usar "Corregir", avisa corrigio: false (para el piloto)', async () => {
    const onGuardar = jest.fn(async () => ({ encolada: true }));
    render(<FormularioPresion onGuardar={onGuardar} onVolver={jest.fn()} />);
    fireEvent.changeText(screen.getByLabelText('Máxima'), '120');
    fireEvent.changeText(screen.getByLabelText('Mínima'), '80');
    fireEvent.press(screen.getByRole('button', { name: 'Seguir' }));
    fireEvent.press(screen.getByRole('button', { name: 'Sí, guardar' }));
    await waitFor(() => expect(onGuardar).toHaveBeenCalledWith(expect.any(Object), { corrigio: false }));
  });

  it('nunca juzga el valor (regla 7.1), ni con números extremos', () => {
    const { toJSON } = render(<FormularioPresion onGuardar={jest.fn()} onVolver={jest.fn()} />);
    fireEvent.changeText(screen.getByLabelText('Máxima'), '300');
    fireEvent.changeText(screen.getByLabelText('Mínima'), '200');
    fireEvent.press(screen.getByRole('button', { name: 'Seguir' }));
    expect(textos(toJSON())).not.toMatch(/anormal|alta|baja|peligro|riesgo|normal|hipertens/i);
  });
});
