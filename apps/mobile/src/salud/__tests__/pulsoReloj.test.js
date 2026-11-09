// Paso "recibir del reloj" del motor (Fase 6R.2b), con un reloj falso que
// entrega DataItem sintéticos con el formato EXACTO del contrato compartido
// con la app del reloj (contratos/datalayer/pulso-v1.json).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { crearDbDePrueba } from '../../testing/sqlJsDb';
import * as lecturasRepo from '../../db/lecturasRepo';
import { createMotor } from '../../sync/motor';
import { ApiError } from '@rv/client';

const CONTRATO = JSON.parse(readFileSync(path.join(__dirname, '../../../../../contratos/datalayer/pulso-v1.json'), 'utf8'));
const AHORA = new Date('2026-11-08T13:00:00.000Z');
const SIN_RED = () => new ApiError(0, 'NETWORK', 'sin red');

const item = (cambio = {}, uri = `wear://reloj1${CONTRATO.ruta}`) => ({ uri, datos: { ...CONTRATO.datos, ...cambio } });

// Reloj falso: entrega lo que tiene y registra las confirmaciones (borrados)
function relojFalso(items = [item()]) {
  const reloj = {
    items: [...items],
    confirmados: [],
    filasAlConfirmar: [],
    falla: null,
    pulsosPendientes: jest.fn(async () => {
      if (reloj.falla) throw reloj.falla;
      return reloj.items.map((i) => ({ ...i }));
    }),
    confirmarPulso: jest.fn(async (uri) => {
      reloj.confirmados.push(uri);
      reloj.items = reloj.items.filter((i) => i.uri !== uri);
      return 1;
    }),
  };
  return reloj;
}

function setup({ reloj = relojFalso(), online = true, insertFalla = false } = {}) {
  let db;
  const getDb = async () => {
    if (!db) {
      const real = await crearDbDePrueba();
      // Para simular un insert fallido sin tocar el código de producción
      db = new Proxy(real, {
        get(t, k) {
          if (k === 'runAsync') {
            return async (sql, params) => {
              if (insertFalla && sql.includes('INSERT OR IGNORE INTO lecturas_pendientes')) throw new Error('disco lleno');
              return t.runAsync(sql, params);
            };
          }
          const v = t[k];
          return typeof v === 'function' ? v.bind(t) : v;
        },
      });
    }
    return db;
  };
  const backend = { online, recibidas: [], feed: 0 };
  const endpoints = {
    registrarLecturas: jest.fn(async (lote) => {
      if (!backend.online) throw SIN_RED();
      backend.recibidas.push(...lote);
      return { recibidas: 1, nuevas: 1, repetidas: 0 };
    }),
    registrarCaida: jest.fn(async () => ({})),
    confirm: jest.fn(async () => ({})),
    registrarInteraccionVoz: jest.fn(async () => {}),
    feed: jest.fn(async () => { if (!backend.online) throw SIN_RED(); backend.feed += 1; return []; }),
    relationships: jest.fn(async () => []),
  };
  const motor = createMotor({
    getDb, endpoints, reloj, generarId: () => 'no-se-usa',
    alarmas: { reprogramar: async () => 0, cancelar: async () => {}, cancelarTodas: async () => {} },
    getUsuario: async () => ({ id: 'u1', rol: 'adulto_mayor' }),
    ahora: () => AHORA,
    logger: { warn() {} },
  });
  // Al confirmar, la lectura ya tiene que estar guardada en el teléfono
  const confirmarOriginal = reloj?.confirmarPulso;
  if (reloj) {
    reloj.confirmarPulso = jest.fn(async (uri) => {
      reloj.filasAlConfirmar.push((await (await getDb()).getAllAsync('SELECT id_origen FROM lecturas_pendientes')).map((f) => f.id_origen));
      return confirmarOriginal(uri);
    });
  }
  return { motor, backend, reloj, getDb };
}

describe('recibir del reloj', () => {
  it('el pulso del contrato se guarda como solo pulso, se confirma DESPUÉS de guardarlo y se sube', async () => {
    const { motor, backend, reloj, getDb } = setup({ online: false });
    await motor.sincronizar();
    const [fila] = await lecturasRepo.pendientes(await getDb());
    expect(fila).toMatchObject({
      id_origen: CONTRATO.lectura.id_origen, fuente: 'reloj_wear_os', sistolica: null, diastolica: null,
      frecuencia_cardiaca: CONTRATO.lectura.frecuencia_cardiaca, medido_en: CONTRATO.lectura.medido_en,
    });
    expect(reloj.confirmados).toEqual([item().uri]);
    expect(reloj.filasAlConfirmar).toEqual([[CONTRATO.lectura.id_origen]]); // guardada antes de confirmar

    backend.online = true;
    await motor.sincronizar();
    expect(backend.recibidas).toEqual([{ ...CONTRATO.lectura, sistolica: null, diastolica: null }]);
    expect(await lecturasRepo.contarPendientes(await getDb())).toBe(0);
  });

  it('no necesita internet: sin red igual se recibe y se confirma', async () => {
    const { motor, reloj, getDb } = setup({ online: false });
    const res = await motor.sincronizar();
    expect(res.error).toBe('sin_conexion');
    expect(res.pulsosReloj).toBe(1);
    expect(reloj.confirmados).toHaveLength(1);
    expect(await lecturasRepo.contarPendientes(await getDb())).toBe(1);
  });

  it('una entrega repetida no duplica (dos veces en la misma tanda y otra vez después)', async () => {
    const reloj = relojFalso([item(), item({}, 'wear://reloj1/rv/pulso/copia')]);
    const { motor, getDb } = setup({ reloj, online: false });
    await motor.sincronizar();
    reloj.items = [item()]; // la Data Layer lo vuelve a entregar
    await motor.sincronizar();
    expect(await lecturasRepo.contarPendientes(await getDb())).toBe(1);
    expect(reloj.confirmados).toHaveLength(3); // todas se confirman: ya está guardada
  });

  it.each([
    ['otra versión', { v: 2 }],
    ['id_origen que no es UUID', { id_origen: 'x' }],
    ['pulso fuera del rango técnico', { frecuencia_cardiaca: 300 }],
    ['pulso como texto', { frecuencia_cardiaca: '72' }],
  ])('un ítem mal formado (%s) se descarta y se confirma, sin guardarse', async (_c, cambio) => {
    const { motor, reloj, getDb } = setup({ reloj: relojFalso([item(cambio)]) });
    await motor.sincronizar();
    expect(await lecturasRepo.contarPendientes(await getDb())).toBe(0);
    expect(reloj.confirmados).toEqual([item().uri]); // confirmado: no vuelve siempre
  });

  it('si el insert falla, NO se confirma: la Data Layer lo vuelve a entregar', async () => {
    const { motor, reloj, getDb } = setup({ insertFalla: true, online: false });
    await motor.sincronizar();
    expect(reloj.confirmados).toEqual([]);
    expect(reloj.items).toHaveLength(1); // sigue en el reloj
    expect(await lecturasRepo.contarPendientes(await getDb())).toBe(0);
  });

  it('si confirmar falla, la próxima entrega no duplica', async () => {
    const reloj = relojFalso();
    const { motor, getDb } = setup({ reloj, online: false });
    reloj.confirmarPulso.mockRejectedValueOnce(new Error('Data Layer ocupada'));
    await motor.sincronizar();
    await motor.sincronizar();
    expect(await lecturasRepo.contarPendientes(await getDb())).toBe(1);
  });

  it('si el reloj no responde, el resto del sync sigue', async () => {
    const reloj = relojFalso();
    reloj.falla = new Error('sin reloj vinculado');
    const { motor, backend } = setup({ reloj });
    const res = await motor.sincronizar();
    expect(res).toMatchObject({ pulsosReloj: 0, feedActualizado: true, error: null });
    expect(backend.feed).toBe(1);
  });

  it('sin reloj (iOS) el paso se saltea', async () => {
    const { motor, backend } = setup({ reloj: null });
    const res = await motor.sincronizar();
    expect(res).toMatchObject({ pulsosReloj: 0, feedActualizado: true });
    expect(backend.recibidas).toEqual([]);
  });
});
