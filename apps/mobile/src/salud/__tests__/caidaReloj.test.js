// Caídas del reloj en el teléfono (Fase 6R.4b), lado JavaScript:
// - el RESPALDO al abrir la app (si el envío nativo no pudo), con el detectado_en
//   del DataItem TAL CUAL, nunca la hora de llegada;
// - la renovación del token de caídas en la sincronización (también la de fondo);
// - los teléfonos al almacenamiento seguro nativo y el borrado al cerrar sesión.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { crearDbDePrueba } from '../../testing/sqlJsDb';
import { createMotor } from '../../sync/motor';
import { ApiError } from '@rv/client';

const CONTRATO = JSON.parse(readFileSync(path.join(__dirname, '../../../../../contratos/datalayer/caida-v1.json'), 'utf8'));
// El teléfono la procesa 3 HORAS después de la caída (por ejemplo, abrió la app más tarde)
const AHORA = new Date(Date.parse(CONTRATO.datos.detectado_en) + 3 * 3600 * 1000);
const DIA = 24 * 3600 * 1000;
const item = (cambio = {}) => ({ uri: `wear://reloj1${CONTRATO.ruta}`, datos: { ...CONTRATO.datos, ...cambio } });

function relojFalso({ caidas = [item()], venceEn = null } = {}) {
  const r = {
    caidas: [...caidas],
    confirmadas: [],
    credencial: venceEn ? { token: 'viejo', venceEn, apiUrl: 'http://gw' } : null,
    acompanantes: null,
    borrada: false,
    pulsosPendientes: jest.fn(async () => []),
    confirmarPulso: jest.fn(async () => 1),
    caidasPendientes: jest.fn(async () => r.caidas.map((c) => ({ ...c }))),
    confirmarCaida: jest.fn(async (uri) => { r.confirmadas.push(uri); r.caidas = r.caidas.filter((c) => c.uri !== uri); return 1; }),
    credencialVenceEn: jest.fn(async () => r.credencial?.venceEn ?? null),
    guardarCredencial: jest.fn(async (token, venceEn, apiUrl) => { r.credencial = { token, venceEn, apiUrl }; }),
    guardarAcompanantes: jest.fn(async (lista) => { r.acompanantes = lista; }),
    borrarCredencial: jest.fn(async () => { r.borrada = true; r.credencial = null; r.acompanantes = null; }),
  };
  return r;
}

function setup({ reloj = relojFalso(), registrarCaida, tokenCaidas, apiUrl = 'http://192.168.0.10:3000' } = {}) {
  let db;
  const getDb = async () => { db ??= await crearDbDePrueba(); return db; };
  const llamadas = [];
  const endpoints = {
    registrarCaida: jest.fn(registrarCaida ?? (async (detectado_en, ubicacion, opciones) => {
      llamadas.push(['caida', detectado_en, opciones]);
      return { id: 'f1', estado: 'notificado' };
    })),
    tokenCaidas: jest.fn(tokenCaidas ?? (async () => ({ token: 'nuevo', vence_en: new Date(AHORA.getTime() + 7 * DIA).toISOString() }))),
    confirm: jest.fn(async () => ({})),
    registrarInteraccionVoz: jest.fn(async () => {}),
    registrarLecturas: jest.fn(async () => ({})),
    feed: jest.fn(async () => []),
    relationships: jest.fn(async () => [{ estado: 'activo', cuidador_nombre: 'Juan', cuidador_telefono: '+54 11 5555-1111' }]),
  };
  const motor = createMotor({
    getDb, endpoints, reloj, apiUrl, generarId: () => 'x',
    alarmas: { reprogramar: async () => 0, cancelar: async () => {}, cancelarTodas: async () => {} },
    getUsuario: async () => ({ id: 'u1', rol: 'adulto_mayor' }),
    ahora: () => AHORA,
    logger: { warn() {} },
  });
  return { motor, reloj, endpoints, llamadas };
}

describe('respaldo de JS: caídas del reloj al abrir la app', () => {
  it('sube la caída del contrato con el detectado_en del reloj TAL CUAL (no la hora de llegada) y origen automático', async () => {
    const { motor, reloj, llamadas } = setup();
    await motor.sincronizar();
    expect(llamadas).toEqual([['caida', CONTRATO.datos.detectado_en, { origen: 'automatico' }]]);
    expect(CONTRATO.datos.detectado_en).not.toBe(AHORA.toISOString()); // el teléfono la procesó 3 h después
    expect(reloj.confirmadas).toEqual([item().uri]); // recién después de que el servidor la tiene
  });

  it('sin red: no se confirma (el DataItem es la cola) y el sync se corta', async () => {
    const { motor, reloj } = setup({ registrarCaida: async () => { throw new ApiError(0, 'NETWORK', 'sin red'); } });
    const res = await motor.sincronizar();
    expect(res.error).toBe('sin_conexion');
    expect(reloj.confirmadas).toEqual([]);
  });

  it('un 503 (guardada sin aviso) no se confirma: se reintenta en la próxima', async () => {
    const { motor, reloj } = setup({ registrarCaida: async () => { throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'x'); } });
    await motor.sincronizar();
    expect(reloj.confirmadas).toEqual([]);
  });

  it('un rechazo permanente (400) se confirma para no insistir', async () => {
    const { motor, reloj } = setup({ registrarCaida: async () => { throw new ApiError(400, 'VALIDATION_ERROR', 'x'); } });
    await motor.sincronizar();
    expect(reloj.confirmadas).toEqual([item().uri]);
  });

  it('una caída mal formada se descarta sin enviarse', async () => {
    const { motor, reloj, endpoints } = setup({ reloj: relojFalso({ caidas: [item({ v: 2 })] }) });
    await motor.sincronizar();
    expect(endpoints.registrarCaida).not.toHaveBeenCalled();
    expect(reloj.confirmadas).toEqual([item().uri]);
  });
});

describe('token de caídas: renovación en la sincronización (también la de segundo plano)', () => {
  it('sin token guardado: pide uno y lo guarda con la URL del gateway', async () => {
    const { motor, reloj, endpoints } = setup();
    await motor.sincronizar();
    expect(endpoints.tokenCaidas).toHaveBeenCalledTimes(1);
    expect(reloj.credencial).toEqual({ token: 'nuevo', venceEn: new Date(AHORA.getTime() + 7 * DIA).toISOString(), apiUrl: 'http://192.168.0.10:3000' });
  });

  it('con un token de menos de un día no lo renueva', async () => {
    const venceEn = new Date(AHORA.getTime() + 6.5 * DIA).toISOString();
    const { motor, endpoints } = setup({ reloj: relojFalso({ venceEn }) });
    await motor.sincronizar();
    expect(endpoints.tokenCaidas).not.toHaveBeenCalled();
  });

  it('con un token de más de un día lo renueva (renovación diaria)', async () => {
    const { motor, reloj, endpoints } = setup({ reloj: relojFalso({ venceEn: new Date(AHORA.getTime() + 5 * DIA).toISOString() }) });
    await motor.sincronizar();
    expect(endpoints.tokenCaidas).toHaveBeenCalledTimes(1);
    expect(reloj.credencial.token).toBe('nuevo');
  });

  it('si no se puede renovar, el resto del sync sigue', async () => {
    const { motor } = setup({ tokenCaidas: async () => { throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'x'); } });
    expect(await motor.sincronizar()).toMatchObject({ feedActualizado: true, error: null });
  });

  it('los teléfonos de los acompañantes van al almacenamiento seguro (para "Llamar a…")', async () => {
    const { motor, reloj } = setup();
    await motor.sincronizar();
    expect(reloj.acompanantes).toEqual([{ nombre: 'Juan', telefono: '+54 11 5555-1111' }]);
  });

  it('al cerrar sesión se borran el token y los teléfonos del almacenamiento seguro', async () => {
    const { motor, reloj } = setup();
    await motor.sincronizar();
    await motor.borrarTodo();
    expect(reloj.borrarCredencial).toHaveBeenCalledTimes(1);
    expect(reloj.credencial).toBeNull();
    expect(reloj.acompanantes).toBeNull();
  });

  it('sin reloj (iOS) no pide token ni lee caídas', async () => {
    const { motor, endpoints } = setup({ reloj: null });
    await motor.sincronizar();
    expect(endpoints.tokenCaidas).not.toHaveBeenCalled();
    expect(endpoints.registrarCaida).not.toHaveBeenCalled();
  });
});
