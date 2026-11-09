// Instrumentación del piloto (8.2b): tablas v4 exactas, sesión anónima,
// tareas, toques, CSV y que el registro sobreviva al cierre de sesión.
import * as Sharing from 'expo-sharing';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { crearDbDePrueba } from '../../testing/sqlJsDb';
import { MIGRACIONES, migrar } from '../../db/schema';
import * as estudioRepo from '../../db/estudioRepo';
import * as caidasRepo from '../../db/caidasRepo';
import { createMotor } from '../../sync/motor';
import { createEstudio } from '../servicio';
import { COLUMNAS, construirCSV, resumen } from '../csv';
import { compartirCSV } from '../exportar';
import { CapaToquesFallidos } from '../CapaToquesFallidos';
import { AccesoPiloto, PanelEstudio } from '../PanelEstudio';

function setup({ nivel = 'estandar' } = {}) {
  let db;
  const getDb = async () => { db ??= await crearDbDePrueba(); return db; };
  const reloj = { t: new Date('2026-10-20T10:00:00.000Z') };
  const nivelActual = { valor: nivel };
  const estudio = createEstudio({ getDb, nivelActual: async () => nivelActual.valor, ahora: () => reloj.t, logger: { warn() {} } });
  const avanzar = (ms) => { reloj.t = new Date(reloj.t.getTime() + ms); };
  return { estudio, getDb, reloj, avanzar, nivelActual };
}

describe('tablas locales v4 (definidas por Ignacio)', () => {
  it('estudio_sesiones y estudio_eventos tienen exactamente sus columnas', async () => {
    const db = await crearDbDePrueba();
    const cols = async (t) => (await db.getAllAsync(`PRAGMA table_info(${t})`)).map((c) => [c.name, c.type, c.notnull]);
    expect(await cols('estudio_sesiones')).toEqual([
      ['id', 'INTEGER', 0], ['codigo_participante', 'TEXT', 1], ['fase', 'TEXT', 1], ['iniciada_en', 'TEXT', 1],
      ['cerrada_en', 'TEXT', 0], ['exportada_en', 'TEXT', 0], ['creado_en', 'TEXT', 1],
    ]);
    expect(await cols('estudio_eventos')).toEqual([
      ['id', 'INTEGER', 0], ['sesion_id', 'INTEGER', 1], ['tipo_evento', 'TEXT', 1], ['tarea', 'TEXT', 0],
      ['inicio', 'TEXT', 0], ['fin', 'TEXT', 0], ['duracion_ms', 'INTEGER', 0], ['exito', 'INTEGER', 0],
      ['nivel_accesibilidad', 'TEXT', 1], ['creado_en', 'TEXT', 1],
    ]);
    const indices = (await db.getAllAsync('PRAGMA index_list(estudio_eventos)')).map((i) => i.name);
    expect(indices).toContain('idx_estudio_eventos_sesion');
  });

  it('no hay columnas de identidad: nunca nombre ni user_id', async () => {
    const db = await crearDbDePrueba();
    for (const t of ['estudio_sesiones', 'estudio_eventos']) {
      const nombres = (await db.getAllAsync(`PRAGMA table_info(${t})`)).map((c) => c.name);
      expect(nombres.some((n) => /user|nombre|email|telefono/.test(n))).toBe(false);
    }
  });

  it('respeta los CHECK y la FK con borrado en cascada', async () => {
    const db = await crearDbDePrueba();
    const id = await estudioRepo.abrirSesion(db, { codigo: 'P01', fase: 'sistema', ahora: new Date() });
    await expect(estudioRepo.abrirSesion(db, { codigo: 'P02', fase: 'otra', ahora: new Date() })).rejects.toThrow();
    const ev = (e) => estudioRepo.registrarEvento(db, id, { tipo_evento: 'toque_fallido', nivel_accesibilidad: 'estandar', creado_en: 'x', ...e });
    await ev({});
    await expect(ev({ tipo_evento: 'clic' })).rejects.toThrow();
    await expect(ev({ nivel_accesibilidad: 'ultra' })).rejects.toThrow();
    await expect(estudioRepo.registrarEvento(db, 999, { tipo_evento: 'toque_fallido', nivel_accesibilidad: 'estandar', creado_en: 'x' })).rejects.toThrow(); // FK
    await estudioRepo.marcarExportadas(db, [id], new Date());
    expect(await estudioRepo.borrarExportadas(db)).toBe(1);
    expect(await db.getFirstAsync('SELECT COUNT(*) AS n FROM estudio_eventos')).toEqual({ n: 0 }); // cascada
  });

  it('migración v3 → v4 sin perder datos', async () => {
    const db = await crearDbDePrueba({ sinMigrar: true });
    for (let i = 0; i < 3; i++) await db.execAsync(MIGRACIONES[i]);
    await db.execAsync('PRAGMA user_version = 3');
    await caidasRepo.encolar(db, { detectado_en: 'x', creado_en: 'x' });
    await migrar(db);
    expect((await db.getFirstAsync('PRAGMA user_version')).user_version).toBe(MIGRACIONES.length); // hasta la última migración, no un número fijo
    expect(await caidasRepo.contarPendientes(db)).toBe(1);
  });
});

describe('sesión de estudio', () => {
  it('sin sesión abierta no se registra nada (consentimiento)', async () => {
    const { estudio, getDb } = setup();
    estudio.iniciarTarea('cargar_remedio');
    await estudio.terminarTarea('cargar_remedio', 1);
    await estudio.toqueFallido();
    expect(await (await getDb()).getFirstAsync('SELECT COUNT(*) AS n FROM estudio_eventos')).toEqual({ n: 0 });
  });

  it('valida el código anónimo y la fase', async () => {
    const { estudio } = setup();
    await expect(estudio.abrir({ codigo: 'Rosa Pérez', fase: 'sistema' })).rejects.toThrow();
    await expect(estudio.abrir({ codigo: 'P07', fase: 'otra' })).rejects.toThrow();
    expect(await estudio.abrir({ codigo: 'P07', fase: 'linea_base' })).toMatchObject({ codigo_participante: 'P07', fase: 'linea_base' });
  });

  it('registra tareas con su duración, éxito y el nivel activo', async () => {
    const { estudio, getDb, avanzar, nivelActual } = setup({ nivel: 'asistido' });
    const s = await estudio.abrir({ codigo: 'P07', fase: 'sistema' });
    estudio.iniciarTarea('confirmar_toma');
    avanzar(4200);
    await estudio.terminarTarea('confirmar_toma', 1);
    nivelActual.valor = 'maximo';
    estudio.iniciarTarea('cargar_remedio');
    avanzar(30000);
    await estudio.terminarTarea('cargar_remedio', 0);
    const ev = await estudioRepo.eventosDe(await getDb(), s.id);
    expect(ev.map((e) => [e.tipo_evento, e.tarea, e.duracion_ms, e.exito, e.nivel_accesibilidad])).toEqual([
      ['tarea', 'confirmar_toma', 4200, 1, 'asistido'],
      ['tarea', 'cargar_remedio', 30000, 0, 'maximo'],
    ]);
  });

  it('cargar_presion (6R.1) es una tarea instrumentada más, con su duración y éxito', async () => {
    const { estudio, getDb, avanzar } = setup();
    const s = await estudio.abrir({ codigo: 'P07', fase: 'sistema' });
    estudio.iniciarTarea('cargar_presion');
    avanzar(18000);
    await estudio.terminarTarea('cargar_presion', 1);
    estudio.iniciarTarea('cargar_presion');
    avanzar(41000);
    await estudio.terminarTarea('cargar_presion', 0); // guardó después de usar "Corregir"
    await estudio.terminarTarea('cargar_presion', 0); // salir de la pantalla ya guardada: se ignora
    const ev = await estudioRepo.eventosDe(await getDb(), s.id);
    expect(ev.map((e) => [e.tarea, e.duracion_ms, e.exito])).toEqual([['cargar_presion', 18000, 1], ['cargar_presion', 41000, 0]]);
  });

  it('una tarea no iniciada o descartada no se registra; siNoEnCurso no reinicia el reloj', async () => {
    const { estudio, getDb, avanzar } = setup();
    const s = await estudio.abrir({ codigo: 'P07', fase: 'sistema' });
    await estudio.terminarTarea('responder_voz', 1); // nunca empezó
    estudio.iniciarTarea('pedir_ayuda');
    estudio.descartarTarea('pedir_ayuda');
    await estudio.terminarTarea('pedir_ayuda', 1);
    estudio.iniciarTarea('confirmar_toma', { siNoEnCurso: true });
    avanzar(5000);
    estudio.iniciarTarea('confirmar_toma', { siNoEnCurso: true }); // recarga de "Hoy"
    avanzar(1000);
    await estudio.terminarTarea('confirmar_toma', 1);
    const ev = await estudioRepo.eventosDe(await getDb(), s.id);
    expect(ev.map((e) => [e.tarea, e.duracion_ms])).toEqual([['confirmar_toma', 6000]]);
  });

  it('cuenta toques fallidos y accidentales', async () => {
    const { estudio, getDb } = setup();
    const s = await estudio.abrir({ codigo: 'P07', fase: 'linea_base' });
    await estudio.toqueFallido();
    await estudio.toqueFallido();
    await estudio.toqueAccidental();
    const r = resumen(await estudioRepo.eventosDe(await getDb(), s.id));
    expect([r.toques_fallidos, r.toques_accidentales]).toEqual([2, 1]);
  });

  it('abrir una sesión cierra la anterior (una sola a la vez)', async () => {
    const { estudio, getDb } = setup();
    await estudio.abrir({ codigo: 'P01', fase: 'linea_base' });
    await estudio.abrir({ codigo: 'P01', fase: 'sistema' });
    const todas = await estudioRepo.sesiones(await getDb());
    expect(todas.map((s) => [s.fase, Boolean(s.cerrada_en)])).toEqual([['linea_base', true], ['sistema', false]]);
  });

  it('el registro sobrevive al cierre de sesión de la app', async () => {
    const { estudio, getDb } = setup();
    const s = await estudio.abrir({ codigo: 'P07', fase: 'sistema' });
    await estudio.toqueFallido();
    const motor = createMotor({
      getDb, endpoints: {}, alarmas: { reprogramar: async () => 0, cancelar: async () => {}, cancelarTodas: async () => {} },
      getUsuario: async () => null, logger: { warn() {} },
    });
    await motor.borrarTodo(); // lo que pasa al cerrar sesión
    expect(await estudioRepo.eventosDe(await getDb(), s.id)).toHaveLength(1);
  });
});

describe('exportación CSV', () => {
  const sesion = { id: 1, codigo_participante: 'P07', fase: 'sistema' };
  const eventos = [
    { tipo_evento: 'tarea', tarea: 'confirmar_toma', inicio: '2026-10-20T10:00:00.000Z', fin: '2026-10-20T10:00:04.200Z', duracion_ms: 4200, exito: 1, nivel_accesibilidad: 'asistido' },
    { tipo_evento: 'toque_fallido', tarea: null, inicio: '2026-10-20T10:01:00.000Z', fin: null, duracion_ms: null, exito: null, nivel_accesibilidad: 'asistido' },
  ];

  it('une sesión y eventos, con las columnas acordadas y sin identidad', () => {
    const csv = construirCSV([{ sesion, eventos }]);
    const [cabecera, ...filas] = csv.trim().split('\r\n');
    expect(cabecera).toBe(COLUMNAS.join(','));
    expect(COLUMNAS).toEqual(['codigo_participante', 'fase', 'tipo_evento', 'tarea', 'inicio', 'fin', 'duracion_ms', 'exito', 'nivel_accesibilidad']);
    expect(filas).toEqual([
      'P07,sistema,tarea,confirmar_toma,2026-10-20T10:00:00.000Z,2026-10-20T10:00:04.200Z,4200,1,asistido',
      'P07,sistema,toque_fallido,,2026-10-20T10:01:00.000Z,,,,asistido',
    ]);
    expect(csv).not.toMatch(/user_id|nombre/);
  });

  it('escapa comas y comillas (RFC 4180)', () => {
    const csv = construirCSV([{ sesion: { ...sesion, codigo_participante: 'P"1,a' }, eventos: [eventos[1]] }]);
    expect(csv.split('\r\n')[1].startsWith('"P""1,a",')).toBe(true);
  });

  it('el resumen da totales y medianas por tarea', () => {
    const r = resumen([...eventos, { ...eventos[0], duracion_ms: 6000, exito: 0 }, { ...eventos[0], duracion_ms: 1000 }]);
    expect(r.tareas.confirmar_toma).toEqual({ cantidad: 3, exitosas: 2, mediana_ms: 4200 });
    expect(r.toques_fallidos).toBe(1);
  });

  it('escribe el archivo y abre la hoja de compartir', async () => {
    await compartirCSV('estudio.csv', 'a,b\r\n');
    expect(Sharing.shareAsync).toHaveBeenCalledWith('file:///cache/estudio.csv', expect.objectContaining({ mimeType: 'text/csv' }));
  });
});

describe('capa de toques fallidos', () => {
  it('cuenta el toque que nadie reclamó y NO lo reclama (no cambia nada)', () => {
    const alTocarFallido = jest.fn();
    const { toJSON } = render(<CapaToquesFallidos alTocarFallido={alTocarFallido} />);
    const capa = toJSON();
    expect(capa.props.onStartShouldSetResponder()).toBe(false);
    expect(alTocarFallido).toHaveBeenCalledTimes(1);
  });
});

describe('acceso y panel de la sesión', () => {
  it('sin código configurado al compilar, no deja entrar', () => {
    render(<AccesoPiloto codigoEsperado="" onAcceso={jest.fn()} />);
    expect(screen.getByText(/falta EXPO_PUBLIC_CODIGO_PILOTO/)).toBeTruthy();
  });

  it('con el código correcto entra; con otro, no', () => {
    const onAcceso = jest.fn();
    render(<AccesoPiloto codigoEsperado="piloto-2026" onAcceso={onAcceso} />);
    fireEvent.changeText(screen.getByLabelText('Código del piloto'), 'otro');
    fireEvent.press(screen.getByRole('button', { name: 'Entrar' }));
    expect(onAcceso).not.toHaveBeenCalled();
    expect(screen.getByText('El código no es correcto.')).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText('Código del piloto'), 'piloto-2026');
    fireEvent.press(screen.getByRole('button', { name: 'Entrar' }));
    expect(onAcceso).toHaveBeenCalled();
  });

  it('no deja iniciar con un nombre en lugar de un código anónimo', () => {
    const onAbrir = jest.fn();
    render(<PanelEstudio sesion={null} cerradas={[]} onAbrir={onAbrir} />);
    fireEvent.changeText(screen.getByLabelText('Código de participante'), 'Rosa Pérez');
    fireEvent.press(screen.getByRole('button', { name: 'Iniciar sesión de estudio' }));
    expect(onAbrir).not.toHaveBeenCalled();
    fireEvent.changeText(screen.getByLabelText('Código de participante'), 'P07');
    fireEvent.press(screen.getByRole('radio', { name: 'Sistema' }));
    fireEvent.press(screen.getByRole('button', { name: 'Iniciar sesión de estudio' }));
    expect(onAbrir).toHaveBeenCalledWith({ codigo: 'P07', fase: 'sistema' });
  });
});
