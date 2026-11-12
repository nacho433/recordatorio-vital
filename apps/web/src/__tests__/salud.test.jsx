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

function setup({ permiso = 'lectura', presion = PRESION, caidas = CAIDAS, alertas = ALERTAS } = {}) {
  return crearControlador({
    usuarioGuardado: CUIDADOR,
    endpoints: {
      relationships: vi.fn().mockResolvedValue([rel(permiso)]),
      lecturasPresion: vi.fn().mockResolvedValue(presion),
      caidas: vi.fn().mockResolvedValue(caidas),
      alertasSalud: vi.fn().mockResolvedValue(alertas),
      resolverCaida: vi.fn().mockResolvedValue({ ...CAIDAS[0], estado: 'resuelto' }),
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
      ['132', '84', 'Carga manual'], ['127', '81', 'Reloj (anterior)'], ['118', '76', 'Reloj (Samsung Health Monitor)']]);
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
