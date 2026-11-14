import { beforeAll, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CUIDADOR, crearControlador, renderPanel } from '../testing/render';
import { crearSocketFalso } from '../testing/socketFalso';

const rel = (nivel_permiso) => ({
  id: 'r1', adulto_mayor_id: 'a1', adulto_mayor_nombre: 'Rosa Pérez', cuidador_id: 'c1', nivel_permiso, estado: 'activo',
});

const PRESION = {
  leyenda: 'Mediciones registradas con su origen (tensiómetro cargado a mano o reloj con Samsung Health Monitor); no reemplazan la consulta médica.',
  desde: '2026-09-15T12:00:00.000Z',
  hasta: '2026-10-15T12:00:00.000Z',
  lecturas: [
    { id: 'l1', medido_en: '2026-10-10T09:00:00.000Z', sistolica: 132, diastolica: 84, frecuencia_cardiaca: null, fuente: 'carga_manual' },
    { id: 'l2', medido_en: '2026-10-14T21:30:00.000Z', sistolica: 127, diastolica: 81, frecuencia_cardiaca: null, fuente: 'health_connect_samsung' },
    { id: 'l3', medido_en: '2026-10-15T08:00:00.000Z', sistolica: 118, diastolica: 76, frecuencia_cardiaca: 70, fuente: 'samsung_health_monitor' },
  ],
};
const CAIDAS = [
  { id: 'f1', origen: 'boton_ayuda', estado: 'notificado', detectado_en: '2026-10-15T10:00:00.000Z', ubicacion: { lat: -34.6037, lon: -58.3816 } },
  { id: 'f2', origen: 'boton_ayuda', estado: 'resuelto', detectado_en: '2026-10-01T10:00:00.000Z', ubicacion: null },
];
const ALERTAS = [
  { id: 'h1', tipo: 'caida', nivel_riesgo: 'alto', ventana_inicio: null, ventana_fin: null, notificado: true, generado_en: '2026-10-15T10:00:01.000Z' },
];

function setup({ permiso = 'lectura', presion = PRESION, caidas = CAIDAS, alertas = ALERTAS, controles = [], feed = [] } = {}) {
  return crearControlador({
    usuarioGuardado: CUIDADOR,
    endpoints: {
      relationships: vi.fn().mockResolvedValue([rel(permiso)]),
      lecturasPresion: vi.fn().mockResolvedValue(presion),
      caidas: vi.fn().mockResolvedValue(caidas),
      alertasSalud: vi.fn().mockResolvedValue(alertas),
      resolverCaida: vi.fn().mockResolvedValue({ ...CAIDAS[0], estado: 'resuelto' }),
      // Controles de presión (6R.6b)
      controlesPresion: vi.fn().mockResolvedValue(controles),
      feed: vi.fn().mockResolvedValue(feed),
      desactivarControlPresion: vi.fn().mockResolvedValue(undefined),
    },
  });
}

// Página diferida con la librería de gráficos: se precarga una vez
beforeAll(async () => { await import('../paginas/Salud'); }, 60000);

const abrir = async (opciones, socket) => {
  const s = setup(opciones);
  renderPanel('/personas/a1/salud', s.controller, s.endpoints, socket);
  await screen.findByRole('heading', { name: 'Salud de Rosa Pérez' }, { timeout: 5000 });
  return s;
};

describe('salud: presión', { timeout: 20000 }, () => {
  it('pide 30 días y muestra la leyenda fija de no reemplazo', async () => {
    const { endpoints } = await abrir();
    expect(screen.getByText(PRESION.leyenda)).toBeInTheDocument();
    const [id, { desde, hasta }] = endpoints.lecturasPresion.mock.calls[0];
    expect(id).toBe('a1');
    expect(Date.parse(hasta) - Date.parse(desde)).toBe(30 * 24 * 3600 * 1000);
  });

  it('ofrece la tabla con cada lectura, como alternativa al gráfico', async () => {
    await abrir();
    const tabla = screen.getByRole('table', { name: 'Lecturas de presión' });
    const filas = within(tabla).getAllByRole('row').slice(1);
    expect(filas.map((f) => within(f).getAllByRole('cell').slice(1).map((c) => c.textContent))).toEqual([
      ['132', '84', 'Carga manual'], ['127', '81', 'Reloj (anterior)'],
      // la lectura del reloj lleva su aviso permanente (C2) junto al origen
      ['118', '76', 'Reloj (Samsung Health Monitor)Medición aproximada del reloj; para mayor precisión, se recomienda un tensiómetro de brazo.']]);
  });

  it('las lecturas de solo pulso del reloj no entran en la presión (el panel no muestra pulso todavía)', async () => {
    const pulso = { id: 'p1', medido_en: '2026-10-12T10:00:00.000Z', sistolica: null, diastolica: null, frecuencia_cardiaca: 70, fuente: 'reloj_wear_os' };
    await abrir({ presion: { ...PRESION, lecturas: [...PRESION.lecturas, pulso] } });
    const tabla = screen.getByRole('table', { name: 'Lecturas de presión' });
    expect(within(tabla).getAllByRole('row').slice(1)).toHaveLength(3);
    expect(within(tabla).queryByText('Reloj')).not.toBeInTheDocument();
  });

  it('con solo lecturas de pulso, dice que no hay mediciones de presión', async () => {
    const pulso = { id: 'p1', medido_en: '2026-10-12T10:00:00.000Z', sistolica: null, diastolica: null, frecuencia_cardiaca: 70, fuente: 'reloj_wear_os' };
    await abrir({ presion: { ...PRESION, lecturas: [pulso] } });
    expect(screen.getByText('Todavía no hay mediciones de presión cargadas.')).toBeInTheDocument();
  });

  it('sin lecturas lo dice en lenguaje simple', async () => {
    await abrir({ presion: { ...PRESION, lecturas: [] } });
    expect(screen.getByText('Todavía no hay mediciones de presión cargadas.')).toBeInTheDocument();
  });

  it('no interpreta: ningún umbral, rango "normal" ni calificativo clínico', async () => {
    await abrir();
    const texto = document.body.textContent.toLowerCase();
    for (const palabra of ['140', '90 mmhg', 'normal', 'alta presión', 'hipertens', 'riesgo', 'elevad']) {
      expect(texto).not.toContain(palabra);
    }
  });

  it('la página no hace pedidos a OpenStreetMap al mostrarse (no hay mapas incrustados)', async () => {
    await abrir();
    expect(document.querySelectorAll('img, iframe, script[src*="openstreetmap"]').length).toBe(0);
  });
});

describe('salud: pedidos de ayuda y alertas', { timeout: 20000 }, () => {
  it('muestra el estado con texto y la ubicación como enlace a OSM en pestaña nueva', async () => {
    await abrir();
    expect(screen.getByText('Avisada a los acompañantes')).toBeInTheDocument();
    expect(screen.getByText('Atendida')).toBeInTheDocument();
    expect(screen.getByText('Sin ubicación')).toBeInTheDocument();
    const mapa = screen.getByRole('link', { name: /Ver en el mapa/ });
    expect(mapa).toHaveAttribute('href', 'https://www.openstreetmap.org/?mlat=-34.6037&mlon=-58.3816#map=17/-34.6037/-58.3816');
    expect(mapa).toHaveAttribute('target', '_blank');
    expect(mapa).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('con permiso de lectura no ofrece "Marcar como atendida"', async () => {
    await abrir({ permiso: 'lectura' });
    expect(screen.queryByRole('button', { name: 'Marcar como atendida' })).toBeNull();
  });

  it('con gestion_completa la marca como atendida tras confirmar (solo las no resueltas)', async () => {
    const { endpoints } = await abrir({ permiso: 'gestion_completa' });
    const botones = screen.getAllByRole('button', { name: 'Marcar como atendida' });
    expect(botones).toHaveLength(1);

    const confirmar = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    await userEvent.click(botones[0]);
    expect(endpoints.resolverCaida).not.toHaveBeenCalled();
    await userEvent.click(botones[0]);
    await waitFor(() => expect(endpoints.resolverCaida).toHaveBeenCalledWith('a1', 'f1'));
    expect(endpoints.caidas).toHaveBeenCalledTimes(2); // recarga la lista
    confirmar.mockRestore();
  });

  it('si el gateway rechaza la acción, lo explica', async () => {
    const s = setup({ permiso: 'gestion_completa' });
    const { ApiError } = await import('@rv/client');
    s.endpoints.resolverCaida.mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'Acceso denegado'));
    renderPanel('/personas/a1/salud', s.controller, s.endpoints);
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await userEvent.click(await screen.findByRole('button', { name: 'Marcar como atendida' }, { timeout: 5000 }));
    expect(await screen.findByText('No tenés permiso para hacer esto.', {}, { timeout: 3000 })).toBeInTheDocument();
    confirmar.mockRestore();
  });

  it('lista las alertas con la prioridad como texto, no como diagnóstico', async () => {
    await abrir();
    expect(screen.getByText(/Pedido de ayuda/, { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByText(/prioridad del aviso: alta/)).toBeInTheDocument();
  });

  it('en vivo: un pedido de ayuda nuevo se anuncia y recarga la lista', async () => {
    const socket = crearSocketFalso();
    const { endpoints } = await abrir({}, socket);
    await waitFor(() => expect(socket.suscripciones()).toContain('a1'));
    act(() => socket.servidor('evento', { tipo: 'health.caida_detectada', adulto_id: 'a1' }));
    expect(await screen.findByText(/Posible caída de Rosa Pérez/)).toBeInTheDocument();
    await waitFor(() => expect(endpoints.caidas).toHaveBeenCalledTimes(2));
  });

  it('desde el detalle de la persona se llega a la página de salud', async () => {
    const s = setup();
    Object.assign(s.endpoints, { feed: vi.fn().mockResolvedValue([]), medications: vi.fn().mockResolvedValue([]), appointments: vi.fn().mockResolvedValue([]) });
    renderPanel('/personas/a1', s.controller, s.endpoints);
    await userEvent.click(await screen.findByRole('link', { name: 'Ver presión y caídas' }, { timeout: 5000 }));
    expect(await screen.findByRole('heading', { name: 'Salud de Rosa Pérez' }, { timeout: 5000 })).toBeInTheDocument();
  });
});

describe('salud: tendencia de presión (Fase 7.5)', { timeout: 20000 }, () => {
  const TENDENCIA = {
    id: 'h2', tipo: 'tendencia_pa', nivel_riesgo: 'medio', notificado: true,
    ventana_inicio: '2026-10-08T12:00:00.000Z', ventana_fin: '2026-10-15T12:00:00.000Z', generado_en: '2026-10-15T12:00:01.000Z',
  };

  it('explica la zona sombreada en lenguaje neutro y lista la alerta', async () => {
    await abrir({ alertas: [TENDENCIA, ...ALERTAS] });
    expect(screen.getByText(/La zona sombreada marca los días en que se notó un cambio sostenido/)).toBeInTheDocument();
    expect(screen.getByText('Tendencia de presión', { selector: 'strong' })).toBeInTheDocument();
    // sin palabras clínicas ni de riesgo en lo que ve el cuidador sobre la presión
    const seccion = screen.getByRole('heading', { name: /Presión arterial/ }).closest('section');
    expect(seccion.textContent).not.toMatch(/hipert|hipot|riesgo|peligro|normal/i);
  });

  it('sin alertas de tendencia no muestra la explicación', async () => {
    await abrir();
    expect(screen.queryByText(/La zona sombreada/)).toBeNull();
  });
});

describe('salud: controles de presión (Fase 6R.6b)', { timeout: 20000 }, () => {
  const CONTROLES = [
    { id: 'k1', hora: '17:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: 2, dias_semana: null, fecha_inicio: '2026-10-01', creado_por: 'c1' },
    { id: 'k2', hora: '09:30', frecuencia_tipo: 'dias_semana', cada_n_dias: null, dias_semana: [1, 4], fecha_inicio: '2026-10-05', creado_por: 'a1' },
    { id: 'k3', hora: '20:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: 1, dias_semana: null, fecha_inicio: '2026-10-05', creado_por: 'otro' },
  ];
  const control = (id, iso, estado, canal = null) => ({ id, tipo_origen: 'medicion_presion', origen_id: 'k1', programado_para: iso, estado, canal_confirmacion: canal });
  const FEED = [
    control('m1', '2026-10-12T20:00:00.000Z', 'confirmado', 'automatico'),
    control('m2', '2026-10-13T20:00:00.000Z', 'confirmado', 'toque'),
    control('m3', '2026-10-14T20:00:00.000Z', 'omitido'),
    { id: 't1', tipo_origen: 'medicacion', programado_para: '2026-10-14T11:00:00.000Z', estado: 'confirmado' },
  ];

  it('lista los controles en lenguaje simple, con quién los configuró', async () => {
    await abrir({ controles: CONTROLES });
    const seccion = screen.getByRole('heading', { name: 'Controles de presión' }).closest('section');
    expect(seccion.textContent).toContain('Cada 2 días a las 17:00');
    expect(seccion.textContent).toContain('Lunes y jueves a las 09:30');
    expect(seccion.textContent).toContain('configurado por vos');
    expect(seccion.textContent).toContain('configurado por Rosa Pérez');
    expect(seccion.textContent).toContain('configurado por otro acompañante');
    expect(seccion.textContent).toContain('La frecuencia la indica el médico');
  });

  it('el historial distingue con registro, sin registro y no medido, sin colores de riesgo', async () => {
    const { endpoints } = await abrir({ controles: CONTROLES, feed: FEED });
    const [, { from, to }] = endpoints.feed.mock.calls[0];
    expect(Date.parse(to) - Date.parse(from)).toBe(14 * 24 * 3600 * 1000);
    const tabla = screen.getByRole('table', { name: /Controles de presión de los últimos 14 días/ });
    const filas = within(tabla).getAllByRole('row').slice(1).map((f) => within(f).getAllByRole('cell')[1].textContent);
    // más reciente primero; la toma de remedio no aparece
    expect(filas).toEqual(['No se midió', 'Dijo que se midió (sin registro)', 'Se midió (con registro)']);
    expect(tabla.closest('section').textContent).not.toMatch(/riesgo|peligro|alta|hipert/i);
  });

  it('con permiso de lectura solo se ve: no se puede agregar, editar ni dar de baja', async () => {
    await abrir({ controles: CONTROLES });
    expect(screen.queryByRole('link', { name: 'Agregar un control de presión' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Dar de baja' })).toBeNull();
  });

  it('con gestion_completa: agregar, editar y dar de baja', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { endpoints } = await abrir({ permiso: 'gestion_completa', controles: CONTROLES.slice(0, 1) });
    expect(screen.getByRole('link', { name: 'Agregar un control de presión' })).toHaveAttribute('href', '/personas/a1/salud/controles/nuevo');
    expect(screen.getByRole('link', { name: 'Editar' })).toHaveAttribute('href', '/personas/a1/salud/controles/k1');
    await userEvent.click(screen.getByRole('button', { name: 'Dar de baja' }));
    await waitFor(() => expect(endpoints.desactivarControlPresion).toHaveBeenCalledWith('a1', 'k1'));
  });

  it('las lecturas del reloj llevan su aviso permanente', async () => {
    const reloj = { id: 'l4', medido_en: '2026-10-15T09:00:00.000Z', sistolica: 121, diastolica: 79, frecuencia_cardiaca: 70, fuente: 'samsung_health_monitor' };
    await abrir({ presion: { ...PRESION, lecturas: [...PRESION.lecturas, reloj] } });
    const tabla = screen.getByRole('table', { name: 'Lecturas de presión' });
    const fila = within(tabla).getAllByRole('row').find((f) => f.textContent.includes('121'));
    expect(fila.textContent).toContain('Medición aproximada del reloj; para mayor precisión, se recomienda un tensiómetro de brazo.');
    expect(screen.getByText(/^Lecturas del reloj: Medición aproximada/)).toBeInTheDocument();
  });
});

describe('formulario de control de presión (Fase 6R.6b)', { timeout: 20000 }, () => {
  const abrirForm = (ruta, { permiso = 'gestion_completa', controles = [] } = {}) => {
    const s = setup({ permiso, controles });
    Object.assign(s.endpoints, {
      crearControlPresion: vi.fn().mockResolvedValue({ id: 'k9' }),
      actualizarControlPresion: vi.fn().mockResolvedValue({ id: 'k1' }),
    });
    renderPanel(ruta, s.controller, s.endpoints);
    return s;
  };

  it('arranca sin frecuencia: no guarda hasta que se elige la que indicó el médico (regla 7.1)', async () => {
    const { endpoints } = abrirForm('/personas/a1/salud/controles/nuevo');
    await screen.findByRole('heading', { name: 'Agregar control de presión' });
    expect(screen.getByRole('radio', { name: 'Cada cierta cantidad de días' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Algunos días de la semana' })).not.toBeChecked();
    await userEvent.type(screen.getByLabelText('Hora'), '17:00');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Elegí la frecuencia que indicó el médico.')).toBeInTheDocument();
    expect(endpoints.crearControlPresion).not.toHaveBeenCalled();
  });

  it('guarda cada N días con el cuerpo exacto que espera reminders', async () => {
    const { endpoints } = abrirForm('/personas/a1/salud/controles/nuevo');
    await screen.findByRole('heading', { name: 'Agregar control de presión' });
    await userEvent.type(screen.getByLabelText('Hora'), '17:00');
    await userEvent.click(screen.getByRole('radio', { name: 'Cada cierta cantidad de días' }));
    await userEvent.type(screen.getByLabelText('Cada cuántos días (1 = todos los días)'), '2');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(endpoints.crearControlPresion).toHaveBeenCalled());
    const [id, cuerpo] = endpoints.crearControlPresion.mock.calls[0];
    expect(id).toBe('a1');
    expect(cuerpo).toMatchObject({ hora: '17:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: 2 });
    expect(cuerpo.fecha_inicio).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(cuerpo).not.toHaveProperty('creado_por'); // lo pone el servidor, desde el JWT
  });

  it('edita un control existente por días de la semana', async () => {
    const c = { id: 'k1', hora: '17:00', frecuencia_tipo: 'dias_semana', cada_n_dias: null, dias_semana: [1], fecha_inicio: '2026-10-01', creado_por: 'c1' };
    const { endpoints } = abrirForm('/personas/a1/salud/controles/k1', { controles: [c] });
    await screen.findByRole('heading', { name: 'Editar control de presión' });
    expect(screen.getByRole('checkbox', { name: 'Lunes' })).toBeChecked();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Jueves' }));
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(endpoints.actualizarControlPresion).toHaveBeenCalledWith('a1', 'k1', {
      hora: '17:00', frecuencia_tipo: 'dias_semana', dias_semana: [1, 4], fecha_inicio: '2026-10-01',
    }));
  });

  it('con permiso de lectura no deja configurar', async () => {
    abrirForm('/personas/a1/salud/controles/nuevo', { permiso: 'lectura' });
    expect(await screen.findByRole('heading', { name: 'No tenés permiso para hacer cambios' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull();
  });
});
