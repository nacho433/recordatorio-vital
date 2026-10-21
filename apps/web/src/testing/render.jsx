// Render de pantallas del panel con el AuthProvider compartido real y un
// controlador de sesión de @rv/client con dobles de los endpoints.
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { createAuthController, createSession } from '@rv/client';
import { AuthProvider } from '@rv/client/react';
import { Rutas } from '../App';
import { EndpointsProvider } from '../servicios-contexto';
import { DependenciasTiempoReal } from '../tiempoReal/TiempoReal';
import { crearSocketFalso } from './socketFalso';

export function memoriaDeSesion() {
  const m = new Map();
  return {
    m,
    getItemAsync: async (k) => (m.has(k) ? m.get(k) : null),
    setItemAsync: async (k, v) => { m.set(k, v); },
    deleteItemAsync: async (k) => { m.delete(k); },
  };
}

export const CUIDADOR = { id: 'c1', rol: 'cuidador', nombre_completo: 'Juan Pérez', email: 'juan@test.com' };

export function crearControlador({ usuarioGuardado = null, endpoints = {} } = {}) {
  const store = memoriaDeSesion();
  if (usuarioGuardado) {
    store.m.set('rv.refreshToken', 'r0');
    store.m.set('rv.user', JSON.stringify(usuarioGuardado));
  }
  const ep = {
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn().mockResolvedValue(null),
    me: vi.fn().mockImplementation(async () => usuarioGuardado),
    relationships: vi.fn().mockResolvedValue([]),
    notificationLog: vi.fn().mockResolvedValue([]),
    perfilAccesibilidadDe: vi.fn().mockResolvedValue({ nivel_soporte: 'estandar', escala_fuente: 1, nivel_contraste: 'normal', densidad: 'normal', ajuste_manual: false }),
    ...endpoints,
  };
  const controller = createAuthController({ endpoints: ep, session: createSession(store) });
  controller.__endpoints = ep;
  return { controller, endpoints: ep, store };
}

// Las páginas usan el mismo doble de endpoints que el controlador de sesión
export function renderPanel(ruta, controller, endpoints = controller.__endpoints ?? {}, socket = crearSocketFalso()) {
  const tiempoReal = { crearSocket: () => socket, renovarSesion: async () => {}, tieneToken: () => true };
  return render(
    <DependenciasTiempoReal.Provider value={tiempoReal}>
    <EndpointsProvider endpoints={endpoints}>
      <AuthProvider controller={controller}>
        <MemoryRouter initialEntries={[ruta]}>
          <Rutas />
        </MemoryRouter>
      </AuthProvider>
    </EndpointsProvider>
    </DependenciasTiempoReal.Provider>,
  );
}
