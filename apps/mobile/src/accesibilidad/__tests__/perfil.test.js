// Nivel de accesibilidad en el teléfono (Fase 8.1): offline-first y
// conciliación con auth sin comparar relojes salvo en un conflicto real.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { crearDbDePrueba } from '../../testing/sqlJsDb';
import { createMotor } from '../../sync/motor';
import { ApiError, perfilDeNivel } from '@rv/client';
import * as perfilLocal from '../perfilLocal';
import { SelectorDeNivel } from '../SelectorDeNivel';
import { TarjetaCambioRemoto } from '../TarjetaCambioRemoto';

const AHORA = new Date('2026-10-20T12:00:00.000Z');

// auth falso: guarda el perfil y le pone una versión (updated_at) nueva en cada cambio
function authFalso(inicial = { ...perfilDeNivel('estandar'), updated_at: 'v0' }) {
  let perfil = inicial;
  let n = 0;
  const caido = { valor: false };
  return {
    caido,
    get perfil() { return perfil; },
    cambiarDesdeElPanel(nivel) { n += 1; perfil = { ...perfilDeNivel(nivel, { ajusteManual: true }), updated_at: `panel-${n}` }; },
    endpoints: {
      perfilAccesibilidad: jest.fn(async () => { if (caido.valor) throw new ApiError(0, 'NETWORK', 'sin red'); return perfil; }),
      guardarPerfilAccesibilidad: jest.fn(async (body) => {
        if (caido.valor) throw new ApiError(0, 'NETWORK', 'sin red');
        n += 1;
        perfil = { ...body, updated_at: `tel-${n}` };
        return perfil;
      }),
      feed: jest.fn(async () => []),
      relationships: jest.fn(async () => []),
    },
  };
}

function setup(auth = authFalso()) {
  let db;
  const getDb = async () => { db ??= await crearDbDePrueba(); return db; };
  const motor = createMotor({
    getDb, endpoints: auth.endpoints,
    alarmas: { reprogramar: async () => 0, cancelar: async () => {}, cancelarTodas: async () => {} },
    getUsuario: async () => ({ id: 'u1', rol: 'adulto_mayor' }),
    ahora: () => AHORA, logger: { warn() {} },
  });
  return { motor, auth, getDb };
}

describe('nivel de accesibilidad offline-first', () => {
  it('sin nada guardado, el teléfono arranca en estándar', async () => {
    const { motor } = setup();
    expect((await motor.perfilAccesibilidad()).nivel).toBe('estandar');
  });

  it('elegir un nivel se aplica al instante, también sin red, y se sube cuando vuelve', async () => {
    const { motor, auth } = setup();
    auth.caido.valor = true;
    await motor.elegirNivel('maximo');
    expect(await motor.perfilAccesibilidad()).toMatchObject({ nivel: 'maximo', ajuste_manual: true, pendiente: true });
    await motor.sincronizar();
    expect((await motor.perfilAccesibilidad()).pendiente).toBe(true); // sin red sigue pendiente, pero aplicado

    auth.caido.valor = false;
    await motor.sincronizar();
    expect(auth.perfil).toMatchObject({ nivel_soporte: 'maximo', escala_fuente: 1.5, ajuste_manual: true });
    expect(await motor.perfilAccesibilidad()).toMatchObject({ nivel: 'maximo', pendiente: false });
  });

  it('un cambio desde el panel (servidor) llega al teléfono si no hay cambio local', async () => {
    const { motor, auth } = setup();
    await motor.sincronizar(); // conoce la versión v0
    auth.cambiarDesdeElPanel('asistido');
    await motor.sincronizar();
    expect(await motor.perfilAccesibilidad()).toMatchObject({ nivel: 'asistido', ajuste_manual: true, pendiente: false });
  });

  it('si el servidor no cambió, el cambio local gana sin mirar relojes', async () => {
    const { motor, auth, getDb } = setup();
    await motor.sincronizar();
    await motor.elegirNivel('asistido');
    // aunque el reloj del teléfono estuviera muy atrasado, no hay conflicto real
    const db = await getDb();
    await perfilLocal.elegir(db, 'asistido', { ajusteManual: true, ahora: new Date('2000-01-01T00:00:00Z') });
    await motor.sincronizar();
    expect(auth.perfil.nivel_soporte).toBe('asistido');
  });

  it('conflicto real (cambiaron los dos): gana el más reciente', async () => {
    const { motor, auth, getDb } = setup();
    await motor.sincronizar();
    const db = await getDb();
    // el panel cambió con una fecha posterior al cambio local
    await perfilLocal.elegir(db, 'maximo', { ajusteManual: true, ahora: new Date('2026-10-20T10:00:00Z') });
    auth.cambiarDesdeElPanel('asistido');
    auth.endpoints.perfilAccesibilidad.mockResolvedValueOnce({ ...auth.perfil, updated_at: '2026-10-20T11:00:00Z' });
    await motor.sincronizar();
    expect((await motor.perfilAccesibilidad()).nivel).toBe('asistido');
  });

  it('conflicto real con el cambio local más reciente: gana el local', async () => {
    const { motor, auth, getDb } = setup();
    await motor.sincronizar();
    const db = await getDb();
    await perfilLocal.elegir(db, 'maximo', { ajusteManual: true, ahora: new Date('2026-10-20T11:30:00Z') });
    auth.cambiarDesdeElPanel('asistido');
    auth.endpoints.perfilAccesibilidad.mockResolvedValueOnce({ ...auth.perfil, updated_at: '2026-10-20T11:00:00Z' });
    await motor.sincronizar();
    expect((await motor.perfilAccesibilidad()).nivel).toBe('maximo');
    expect(auth.perfil.nivel_soporte).toBe('maximo');
  });

  it('cerrar sesión vuelve al estándar: el nivel es de cada persona', async () => {
    const { motor } = setup();
    await motor.elegirNivel('maximo');
    await motor.borrarTodo();
    expect((await motor.perfilAccesibilidad()).nivel).toBe('estandar');
  });

  it('avisa a la interfaz cuando cambia el nivel', async () => {
    const { motor } = setup();
    const oyente = jest.fn();
    motor.suscribir(oyente);
    await motor.elegirNivel('asistido');
    expect(oyente).toHaveBeenCalled();
  });
});

describe('cambio desde afuera (8.3): la persona siempre puede volver atrás', () => {
  it('un cambio desde el panel se avisa con el nivel anterior', async () => {
    const { motor, auth } = setup();
    await motor.sincronizar();
    auth.cambiarDesdeElPanel('maximo');
    await motor.sincronizar();
    expect(await motor.perfilAccesibilidad()).toMatchObject({ nivel: 'maximo', cambio_remoto: { anterior: 'estandar' } });
  });

  it('"Volver" elige el anterior a mano y lo sube; el aviso desaparece', async () => {
    const { motor, auth } = setup();
    await motor.sincronizar();
    auth.cambiarDesdeElPanel('maximo');
    await motor.sincronizar();
    await motor.elegirNivel('estandar', { ajusteManual: true });
    expect((await motor.perfilAccesibilidad()).cambio_remoto).toBeNull();
    await motor.sincronizar();
    expect(auth.perfil).toMatchObject({ nivel_soporte: 'estandar', ajuste_manual: true });
    expect((await motor.perfilAccesibilidad()).nivel).toBe('estandar');
  });

  it('"Así está bien" deja el nivel y saca el aviso', async () => {
    const { motor, auth } = setup();
    await motor.sincronizar();
    auth.cambiarDesdeElPanel('asistido');
    await motor.sincronizar();
    await motor.descartarCambioRemoto();
    expect(await motor.perfilAccesibilidad()).toMatchObject({ nivel: 'asistido', cambio_remoto: null });
  });

  it('no avisa en el primer sync (punto de partida) ni si el nivel no cambió', async () => {
    const { motor, auth } = setup(authFalso({ ...perfilDeNivel('asistido'), updated_at: 'v0' }));
    await motor.sincronizar();
    expect(await motor.perfilAccesibilidad()).toMatchObject({ nivel: 'asistido', cambio_remoto: null });
    auth.cambiarDesdeElPanel('asistido');
    await motor.sincronizar();
    expect((await motor.perfilAccesibilidad()).cambio_remoto).toBeNull();
  });

  it('la tarjeta ofrece volver al anterior o dejarlo', () => {
    const onVolver = jest.fn();
    const onAceptar = jest.fn();
    render(<TarjetaCambioRemoto perfil={{ nivel: 'maximo', cambio_remoto: { anterior: 'estandar' } }} onVolver={onVolver} onAceptar={onAceptar} />);
    expect(screen.getByText(/Siempre decidís vos/)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Volver a Estándar' }));
    fireEvent.press(screen.getByRole('button', { name: 'Así está bien' }));
    expect(onVolver).toHaveBeenCalled();
    expect(onAceptar).toHaveBeenCalled();
  });

  it('sin cambio de afuera no muestra nada', () => {
    const { toJSON } = render(<TarjetaCambioRemoto perfil={{ nivel: 'maximo', cambio_remoto: null }} onVolver={jest.fn()} onAceptar={jest.fn()} />);
    expect(toJSON()).toBeNull();
  });
});

describe('pantalla "Tamaño y contraste"', () => {
  it('muestra los 3 niveles con vista previa y marca el actual', () => {
    render(<SelectorDeNivel nivel="asistido" onElegir={jest.fn()} />);
    expect(screen.getByText('Asistido (el que usás ahora)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Elegido' })).toBeTruthy();
    expect(screen.getAllByText('Ejemplo: Enalapril 10 mg, a las 20:00')).toHaveLength(3);
  });

  it('elegir otro nivel avisa cuál', () => {
    const onElegir = jest.fn();
    render(<SelectorDeNivel nivel="estandar" onElegir={onElegir} />);
    fireEvent.press(screen.getByRole('button', { name: 'Elegir Máximo' }));
    expect(onElegir).toHaveBeenCalledWith('maximo');
  });

  it('cada vista previa se ve en su propio nivel (letra más grande en Máximo)', () => {
    render(<SelectorDeNivel nivel="estandar" onElegir={jest.fn()} />);
    const [estandar, , maximo] = screen.getAllByText('Ejemplo: Enalapril 10 mg, a las 20:00');
    const tam = (n) => [n.props.style].flat(Infinity).reduce((t, s) => s?.fontSize ?? t, 0);
    expect(tam(maximo)).toBe(30);
    expect(tam(estandar)).toBe(20);
  });
});
