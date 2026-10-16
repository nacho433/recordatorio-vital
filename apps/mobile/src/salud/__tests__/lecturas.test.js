import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { crearDbDePrueba } from '../../testing/sqlJsDb';
import { createMotor } from '../../sync/motor';
import * as metaRepo from '../../db/metaRepo';
import { ApiError } from '@rv/client';
import { aLectura, enLotes, ORIGEN_SAMSUNG } from '../lecturas';
import { createHealthConnect, DISPONIBILIDAD, PERMISO_PRESION } from '../healthConnect';
import { ConexionPresion } from '../ConexionPresion';

const AHORA = new Date('2026-10-15T12:00:00.000Z');

const registro = (id, time, sis = 128, dia = 82, extra = {}) => ({
  recordType: 'BloodPressure',
  time,
  systolic: { inMillimetersOfMercury: sis },
  diastolic: { inMillimetersOfMercury: dia },
  metadata: { id, dataOrigin: ORIGEN_SAMSUNG, lastModifiedTime: time, ...extra.metadata },
});

describe('conversión y validación (mismas reglas que el servidor)', () => {
  it('convierte un registro de Samsung Health, sin frecuencia cardíaca', () => {
    expect(aLectura(registro('hc-1', '2026-10-15T10:00:00Z', 128.4, 81.6), AHORA)).toEqual({
      hc_record_id: 'hc-1', sistolica: 128, diastolica: 82, medido_en: '2026-10-15T10:00:00.000Z',
    });
  });

  it.each([
    ['otro origen (no Samsung Health)', registro('a', '2026-10-15T10:00:00Z', 128, 82, { metadata: { dataOrigin: 'com.otra.app' } })],
    ['sin id', registro(undefined, '2026-10-15T10:00:00Z')],
    ['id de más de 128', registro('x'.repeat(129), '2026-10-15T10:00:00Z')],
    ['sistólica fuera de rango técnico', registro('a', '2026-10-15T10:00:00Z', 20, 10)],
    ['incoherente', registro('a', '2026-10-15T10:00:00Z', 80, 90)],
    ['futuro', registro('a', '2026-10-15T13:00:00Z')],
    ['fuera de las particiones', registro('a', '2025-12-31T23:00:00Z')],
    ['fecha inválida', registro('a', 'ayer')],
  ])('descarta: %s', (_caso, r) => {
    expect(aLectura(r, AHORA)).toBeNull();
  });

  it('arma lotes de hasta 500', () => {
    expect(enLotes(Array.from({ length: 1001 }, (_, i) => i)).map((l) => l.length)).toEqual([500, 500, 1]);
  });
});

function fuenteFalsa(registros, { estado = 'listo', falla = null } = {}) {
  return {
    estado,
    disponibilidad: jest.fn(async function () { return this.estado; }),
    // Pagina de a 2 para probar el pageToken
    leerPresion: jest.fn(async ({ desde, hasta, pageToken }) => {
      if (falla) throw falla;
      const enRango = registros.filter((r) => r.time >= desde && r.time <= hasta);
      const i = pageToken ? Number(pageToken) : 0;
      return { registros: enRango.slice(i, i + 2), pageToken: i + 2 < enRango.length ? String(i + 2) : null };
    }),
  };
}

function setup({ fuente, registrarLecturas, enPrimerPlano } = {}) {
  let db;
  const getDb = async () => { db ??= await crearDbDePrueba(); return db; };
  const reloj = { t: AHORA };
  const backend = { lotes: [], online: true };
  const endpoints = {
    feed: jest.fn(async () => []),
    relationships: jest.fn(async () => []),
    registrarLecturas: jest.fn(registrarLecturas ?? (async (lote) => {
      if (!backend.online) throw new ApiError(0, 'NETWORK', 'sin red');
      backend.lotes.push(lote);
      return { recibidas: lote.length, nuevas: lote.length, repetidas: 0 };
    })),
  };
  const motor = createMotor({
    getDb, endpoints, fuenteLecturas: fuente, enPrimerPlano,
    alarmas: { reprogramar: async () => 0, cancelar: async () => {}, cancelarTodas: async () => {} },
    getUsuario: async () => ({ id: 'u1', rol: 'adulto_mayor' }),
    ahora: () => reloj.t,
    logger: { warn() {} },
  });
  return { motor, backend, endpoints, getDb, reloj };
}

const enviadas = (backend) => backend.lotes.flat().map((l) => l.hc_record_id);

describe('lectura incremental en el motor de sync', () => {
  it('la primera vez trae 30 días, pagina, descarta inválidas y guarda la marca', async () => {
    const fuente = fuenteFalsa([
      registro('viejo', '2026-09-01T10:00:00.000Z'), // más de 30 días: no se pide
      registro('a', '2026-10-01T10:00:00.000Z'),
      registro('b', '2026-10-10T10:00:00.000Z'),
      registro('malo', '2026-10-11T10:00:00.000Z', 80, 90),
      registro('c', '2026-10-15T11:00:00.000Z'),
    ]);
    const { motor, backend, getDb } = setup({ fuente });
    const res = await motor.sincronizar();
    expect(res.lecturas).toBe(3);
    expect(enviadas(backend)).toEqual(['a', 'b', 'c']);
    expect(fuente.leerPresion.mock.calls[0][0].desde).toBe('2026-09-15T12:00:00.000Z');
    expect(fuente.leerPresion).toHaveBeenCalledTimes(2); // dos páginas
    expect(await metaRepo.leer(await getDb(), metaRepo.CLAVES.HC_ULTIMA_LECTURA)).toBe(AHORA.toISOString());
  });

  it('después solo envía lo nuevo, incluida una medición que llegó tarde a Health Connect', async () => {
    const lista = [registro('a', '2026-10-15T10:00:00.000Z')];
    const fuente = fuenteFalsa(lista);
    const { motor, backend, reloj } = setup({ fuente });
    await motor.sincronizar();

    // 2 h después: una medición nueva y otra de las 9:00 que el reloj pasó recién ahora
    reloj.t = new Date('2026-10-15T14:00:00.000Z');
    lista.push(registro('nueva', '2026-10-15T13:30:00.000Z'));
    lista.push(registro('tardia', '2026-10-15T09:00:00.000Z', 130, 85, { metadata: { lastModifiedTime: '2026-10-15T13:50:00.000Z' } }));
    backend.lotes.length = 0;
    await motor.sincronizar();
    expect(enviadas(backend).sort()).toEqual(['nueva', 'tardia']); // 'a' no se reenvía
    expect(fuente.leerPresion.mock.calls.at(-1)[0].desde).toBe('2026-10-08T12:00:00.000Z'); // relee 7 días
  });

  it('sin red: la marca no avanza y se reintenta', async () => {
    const fuente = fuenteFalsa([registro('a', '2026-10-15T10:00:00.000Z')]);
    const { motor, backend, getDb } = setup({ fuente });
    backend.online = false;
    const res = await motor.sincronizar();
    expect(res.error).toBe('sin_conexion');
    expect(await metaRepo.leer(await getDb(), metaRepo.CLAVES.HC_ULTIMA_LECTURA)).toBeNull();
    backend.online = true;
    await motor.sincronizar();
    expect(enviadas(backend)).toEqual(['a']);
  });

  it('un rechazo permanente no traba la subida', async () => {
    const fuente = fuenteFalsa([registro('a', '2026-10-15T10:00:00.000Z')]);
    const { motor, getDb } = setup({ fuente, registrarLecturas: async () => { throw new ApiError(400, 'VALIDATION_ERROR', 'x'); } });
    const res = await motor.sincronizar();
    expect(res).toMatchObject({ feedActualizado: true, error: null });
    expect(await metaRepo.leer(await getDb(), metaRepo.CLAVES.HC_ULTIMA_LECTURA)).toBe(AHORA.toISOString());
  });

  it('si Health Connect falla o no está listo, el resto del sync sigue', async () => {
    const rota = fuenteFalsa([], { falla: new Error('SecurityException') });
    expect(await setup({ fuente: rota }).motor.sincronizar()).toMatchObject({ feedActualizado: true, error: null, lecturas: 0 });
    const sinPermiso = fuenteFalsa([registro('a', '2026-10-15T10:00:00.000Z')], { estado: 'sin_permiso' });
    const { motor, endpoints } = setup({ fuente: sinPermiso });
    await motor.sincronizar();
    expect(sinPermiso.leerPresion).not.toHaveBeenCalled();
    expect(endpoints.registrarLecturas).not.toHaveBeenCalled();
  });

  it('en segundo plano no lee Health Connect (no se pide ese permiso)', async () => {
    const fuente = fuenteFalsa([registro('a', '2026-10-15T10:00:00.000Z')]);
    const { motor } = setup({ fuente, enPrimerPlano: () => false });
    await motor.sincronizar();
    expect(fuente.disponibilidad).not.toHaveBeenCalled();
    expect(fuente.leerPresion).not.toHaveBeenCalled();
  });

  it('orden: las lecturas van después de caídas, confirmaciones y voz, y antes del feed', async () => {
    const orden = [];
    const fuente = fuenteFalsa([registro('a', '2026-10-15T10:00:00.000Z')]);
    const { motor, endpoints } = setup({ fuente, registrarLecturas: async () => { orden.push('lecturas'); } });
    endpoints.feed.mockImplementation(async () => { orden.push('feed'); return []; });
    await motor.sincronizar();
    expect(orden).toEqual(['lecturas', 'feed']);
  });
});

describe('adaptador de Health Connect', () => {
  function hcFalso({ sdk = 3, otorgados = [], registros = [] } = {}) {
    return {
      SdkAvailabilityStatus: { SDK_UNAVAILABLE: 1, SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED: 2, SDK_AVAILABLE: 3 },
      getSdkStatus: jest.fn(async () => sdk),
      initialize: jest.fn(async () => true),
      getGrantedPermissions: jest.fn(async () => otorgados),
      requestPermission: jest.fn(async () => [PERMISO_PRESION]),
      readRecords: jest.fn(async () => ({ records: registros, pageToken: '' })),
    };
  }

  it('sin módulo (iOS) no está soportado', async () => {
    expect(await createHealthConnect(null).disponibilidad()).toBe(DISPONIBILIDAD.NO_SOPORTADO);
  });

  it('distingue no instalado, sin permiso y listo', async () => {
    expect(await createHealthConnect(hcFalso({ sdk: 2 })).disponibilidad()).toBe(DISPONIBILIDAD.NO_INSTALADO);
    expect(await createHealthConnect(hcFalso({ sdk: 1 })).disponibilidad()).toBe(DISPONIBILIDAD.NO_SOPORTADO);
    expect(await createHealthConnect(hcFalso()).disponibilidad()).toBe(DISPONIBILIDAD.SIN_PERMISO);
    expect(await createHealthConnect(hcFalso({ otorgados: [PERMISO_PRESION] })).disponibilidad()).toBe(DISPONIBILIDAD.LISTO);
  });

  it('pide SOLO el permiso de leer presión', async () => {
    const hc = hcFalso();
    expect(await createHealthConnect(hc).pedirPermiso()).toBe(true);
    expect(hc.requestPermission).toHaveBeenCalledWith([{ accessType: 'read', recordType: 'BloodPressure' }]);
  });

  it('lee presión filtrando por Samsung Health, en orden ascendente', async () => {
    const hc = hcFalso({ registros: [registro('a', '2026-10-15T10:00:00Z')] });
    const r = await createHealthConnect(hc).leerPresion({ desde: 'd', hasta: 'h' });
    expect(hc.readRecords).toHaveBeenCalledWith('BloodPressure', {
      timeRangeFilter: { operator: 'between', startTime: 'd', endTime: 'h' },
      dataOriginFilter: [ORIGEN_SAMSUNG],
      ascendingOrder: true,
      pageSize: 500,
    });
    expect(r).toEqual({ registros: [expect.objectContaining({ recordType: 'BloodPressure' })], pageToken: null });
  });
});

describe('tarjeta para conectar la presión', () => {
  const fuenteUI = (estado) => ({
    disponibilidad: jest.fn(async () => estado),
    pedirPermiso: jest.fn(async () => true),
    abrirInstalacion: jest.fn(),
  });

  it('explica antes de pedir el permiso, con la leyenda de no reemplazo', async () => {
    const fuente = fuenteUI(DISPONIBILIDAD.SIN_PERMISO);
    const onConectada = jest.fn();
    render(<ConexionPresion fuente={fuente} pospuesta={false} onPosponer={jest.fn()} onConectada={onConectada} />);
    expect(await screen.findByText(/no reemplaza un tensiómetro/)).toBeTruthy();
    expect(fuente.pedirPermiso).not.toHaveBeenCalled();
    fireEvent.press(screen.getByRole('button', { name: 'Permitir leer la presión' }));
    await waitFor(() => expect(onConectada).toHaveBeenCalled());
  });

  it('si falta Health Connect, guía a instalarlo', async () => {
    const fuente = fuenteUI(DISPONIBILIDAD.NO_INSTALADO);
    render(<ConexionPresion fuente={fuente} pospuesta={false} onPosponer={jest.fn()} onConectada={jest.fn()} />);
    fireEvent.press(await screen.findByRole('button', { name: 'Instalar Health Connect' }));
    expect(fuente.abrirInstalacion).toHaveBeenCalled();
  });

  it('"Ahora no" la pospone; después queda solo un botón para conectar', async () => {
    const onPosponer = jest.fn();
    const { rerender } = render(
      <ConexionPresion fuente={fuenteUI(DISPONIBILIDAD.SIN_PERMISO)} pospuesta={false} onPosponer={onPosponer} onConectada={jest.fn()} />,
    );
    fireEvent.press(await screen.findByRole('button', { name: 'Ahora no' }));
    expect(onPosponer).toHaveBeenCalled();
    rerender(<ConexionPresion fuente={fuenteUI(DISPONIBILIDAD.SIN_PERMISO)} pospuesta onPosponer={onPosponer} onConectada={jest.fn()} />);
    expect(await screen.findByRole('button', { name: 'Conectar la presión del reloj' })).toBeTruthy();
  });

  it('en iOS o sin soporte no muestra nada; conectada, una sola línea', async () => {
    const { toJSON } = render(<ConexionPresion fuente={null} pospuesta={false} onPosponer={jest.fn()} onConectada={jest.fn()} />);
    await waitFor(() => expect(toJSON()).toBeNull());
    render(<ConexionPresion fuente={fuenteUI(DISPONIBILIDAD.LISTO)} pospuesta={false} onPosponer={jest.fn()} onConectada={jest.fn()} />);
    expect(await screen.findByText('Presión del reloj conectada.')).toBeTruthy();
  });
});
