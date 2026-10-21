// Motor de accesibilidad en la app (8.2a): la telemetría se registra en los
// puntos correctos, solo en el teléfono, y la sugerencia respeta la decisión.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { crearDbDePrueba } from '../../testing/sqlJsDb';
import { createMotor } from '../../sync/motor';
import * as feedRepo from '../../db/feedRepo';
import * as telemetria from '../telemetria';
import { fechaLocal } from '@rv/client';
import { Boton, ToquesContext } from '../../ui/components';
import { PedidoDeAyuda } from '../../salud/PedidoDeAyuda';
import { TarjetaSugerencia } from '../TarjetaSugerencia';

function setup(reloj = { t: new Date(2026, 9, 20, 9, 0) }) {
  let db;
  const getDb = async () => { db ??= await crearDbDePrueba(); return db; };
  const endpoints = {
    feed: jest.fn(async () => []), relationships: jest.fn(async () => []), confirm: jest.fn(),
    registrarInteraccionVoz: jest.fn(),
    perfilAccesibilidad: jest.fn(async () => { throw new Error('sin red'); }),
  };
  const motor = createMotor({
    getDb, endpoints,
    alarmas: { reprogramar: async () => 0, cancelar: async () => {}, cancelarTodas: async () => {} },
    getUsuario: async () => ({ id: 'u1', rol: 'adulto_mayor' }),
    ahora: () => reloj.t, logger: { warn() {} },
  });
  return { motor, getDb, endpoints, reloj };
}

const fila = (id, programado, tipo = 'medicacion') => ({
  id, user_id: 'u1', tipo_origen: tipo, origen_id: 'o', titulo: 'Enalapril', estado: 'pendiente',
  canal_confirmacion: null, confirmado_en: null, programado_para: programado.toISOString(), sincronizado_en: null,
});

async function hoyDe(getDb, reloj) {
  return (await telemetria.leerTelemetria(await getDb())).dias[fechaLocal(reloj.t)];
}

describe('telemetría del motor (solo en el teléfono)', () => {
  it('al confirmar una toma registra la demora desde la hora programada', async () => {
    const { motor, getDb, reloj } = setup();
    const db = await getDb();
    await feedRepo.guardarVentana(db, 'u1', [fila('a', new Date(2026, 9, 20, 8, 35))], {
      desde: new Date(2026, 9, 20).toISOString(), hasta: new Date(2026, 9, 22).toISOString(), limpiarAntesDe: new Date(2026, 9, 18).toISOString(),
    });
    await motor.confirmar('a');
    expect((await hoyDe(getDb, reloj)).demoras).toEqual([25]);
  });

  it('una cita o una toma confirmada antes de hora no cuentan como demora', async () => {
    const { motor, getDb, reloj } = setup();
    const db = await getDb();
    await feedRepo.guardarVentana(db, 'u1', [fila('c', new Date(2026, 9, 20, 8, 0), 'cita'), fila('b', new Date(2026, 9, 20, 10, 0))], {
      desde: new Date(2026, 9, 20).toISOString(), hasta: new Date(2026, 9, 22).toISOString(), limpiarAntesDe: new Date(2026, 9, 18).toISOString(),
    });
    await motor.confirmar('c');
    await motor.confirmar('b');
    expect(await hoyDe(getDb, reloj)).toBeUndefined();
  });

  it('cada conversación de voz suma sus intentos no entendidos', async () => {
    const { motor, getDb, reloj } = setup();
    await motor.registrarMetricaVoz({ intencion: 'no_entendido', exito: false, intentos: 2, duracion_ms: 1, reconocido_en: reloj.t.toISOString() });
    await motor.registrarMetricaVoz({ intencion: 'confirmar', exito: true, intentos: 3, duracion_ms: 1, reconocido_en: reloj.t.toISOString() });
    expect(await hoyDe(getDb, reloj)).toMatchObject({ voz_intentos: 5, voz_no_entendidas: 4 });
  });

  it('cerrar sesión borra la telemetría', async () => {
    const { motor, getDb, reloj } = setup();
    await motor.registrarToqueAccidental();
    await motor.borrarTodo();
    expect(await hoyDe(getDb, reloj)).toBeUndefined();
  });

  it('nunca se envía al servidor', async () => {
    const { motor, endpoints } = setup();
    await motor.registrarToqueAccidental();
    await motor.sincronizar();
    const llamadas = Object.values(endpoints).flatMap((f) => f.mock.calls).map((c) => JSON.stringify(c));
    expect(llamadas.some((c) => /accidental|telemetr|voz_no_entendidas/.test(c))).toBe(false);
  });
});

describe('sugerencias', () => {
  async function conToquesAccidentales(motor, reloj) {
    for (let d = 4; d >= 0; d--) {
      reloj.t = new Date(2026, 9, 20 - d, 9, 0);
      await motor.registrarToqueAccidental();
    }
  }

  it('sugiere subir y, si acepta, aplica el nivel SIN marcarlo como manual', async () => {
    const { motor, reloj } = setup();
    await conToquesAccidentales(motor, reloj);
    const s = await motor.sugerenciaAccesibilidad({ escalaSistema: 1 });
    expect(s).toMatchObject({ regla: 'R3', nivelSugerido: 'asistido' });
    await motor.responderSugerencia(s, true);
    expect(await motor.perfilAccesibilidad()).toMatchObject({ nivel: 'asistido', ajuste_manual: false });
  });

  it('si dice que no, se silencia 7 días', async () => {
    const { motor, reloj } = setup();
    await conToquesAccidentales(motor, reloj);
    await motor.responderSugerencia(await motor.sugerenciaAccesibilidad(), false);
    expect(await motor.sugerenciaAccesibilidad()).toBeNull();
    expect((await motor.perfilAccesibilidad()).nivel).toBe('estandar');
  });

  it('con un nivel elegido a mano, el motor no sugiere', async () => {
    const { motor, reloj } = setup();
    await motor.elegirNivel('estandar', { ajusteManual: true });
    await conToquesAccidentales(motor, reloj);
    expect(await motor.sugerenciaAccesibilidad({ escalaSistema: 2 })).toBeNull();
  });

  it('R1 solo al primer uso: si no corresponde, no se vuelve a mirar', async () => {
    const { motor } = setup();
    expect(await motor.sugerenciaAccesibilidad({ escalaSistema: 1 })).toBeNull();
    expect(await motor.sugerenciaAccesibilidad({ escalaSistema: 1.7 })).toBeNull();
    const otro = setup().motor;
    expect(await otro.sugerenciaAccesibilidad({ escalaSistema: 1.7 })).toMatchObject({ regla: 'R1', nivelSugerido: 'maximo' });
  });
});

describe('toques accidentales en la interfaz', () => {
  it('un doble toque sobre el mismo botón se cuenta, y el botón hace lo de siempre', () => {
    jest.useFakeTimers({ now: 1_000_000 });
    try {
      const toqueRepetido = jest.fn();
      const onPress = jest.fn();
      render(<ToquesContext.Provider value={{ toqueRepetido }}><Boton titulo="Guardar" onPress={onPress} /></ToquesContext.Provider>);
      const b = screen.getByRole('button', { name: 'Guardar' });
      fireEvent.press(b);
      act(() => { jest.advanceTimersByTime(300); });
      fireEvent.press(b);
      expect(toqueRepetido).toHaveBeenCalledTimes(1);
      expect(onPress).toHaveBeenCalledTimes(2);
      act(() => { jest.advanceTimersByTime(2000); });
      fireEvent.press(b);
      expect(toqueRepetido).toHaveBeenCalledTimes(1); // toques separados no cuentan
    } finally {
      jest.useRealTimers();
    }
  });

  it('sin proveedor no se cuenta nada (y no falla)', () => {
    const onPress = jest.fn();
    render(<Boton titulo="X" onPress={onPress} />);
    fireEvent.press(screen.getByRole('button', { name: 'X' }));
    fireEvent.press(screen.getByRole('button', { name: 'X' }));
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it('"No, fue sin querer" en el botón de ayuda se cuenta como accidental', () => {
    const onSinQuerer = jest.fn();
    const onCerrar = jest.fn();
    render(<PedidoDeAyuda pedirAyuda={jest.fn()} obtenerUbicacion={jest.fn()} acompanantes={jest.fn()} llamar={jest.fn()} onCerrar={onCerrar} onSinQuerer={onSinQuerer} />);
    fireEvent.press(screen.getByRole('button', { name: 'No, fue sin querer' }));
    expect(onSinQuerer).toHaveBeenCalledTimes(1);
    expect(onCerrar).toHaveBeenCalledTimes(1);
  });
});

describe('tarjeta de sugerencia', () => {
  const s = { regla: 'R2', nivelSugerido: 'asistido', motivo: 'Notamos que varios días te llevó un rato confirmar las tomas.', pregunta: '¿Querés letras y botones más grandes?' };

  it('explica el motivo y deja decidir', () => {
    const onResponder = jest.fn();
    render(<TarjetaSugerencia sugerencia={s} onResponder={onResponder} />);
    expect(screen.getByText(/te llevó un rato confirmar las tomas\. ¿Querés letras y botones más grandes\?/)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'No, así está bien' }));
    expect(onResponder).toHaveBeenCalledWith(false);
  });

  it('sin sugerencia no ocupa lugar', () => {
    const { toJSON } = render(<TarjetaSugerencia sugerencia={null} onResponder={jest.fn()} />);
    expect(toJSON()).toBeNull();
  });
});
