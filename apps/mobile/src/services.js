// Instancias únicas de la app (cliente API, sesión, controlador de auth).
// Las pantallas las usan desde acá; los tests crean las suyas con dobles.
import * as SecureStore from 'expo-secure-store';
import { API_URL } from './config';
import { createApiClient } from './api/client';
import { createEndpoints } from './api/endpoints';
import { createSession } from './auth/session';
import { createAuthController } from './auth/authController';

export const session = createSession(SecureStore);
export const api = createApiClient({ baseUrl: API_URL, session });
export const endpoints = createEndpoints(api);

// Ganchos del ciclo de sesión; las etapas siguientes los completan
// (sincronización offline, alarmas locales y registro del dispositivo para push)
export const sessionHooks = {
  onSignedIn: async () => {},
  beforeSignOut: async () => {},
  afterSignOut: async () => {},
};

export const auth = createAuthController({
  endpoints,
  session,
  hooks: {
    onSignedIn: (user) => sessionHooks.onSignedIn(user),
    beforeSignOut: () => sessionHooks.beforeSignOut(),
    afterSignOut: () => sessionHooks.afterSignOut(),
  },
});
