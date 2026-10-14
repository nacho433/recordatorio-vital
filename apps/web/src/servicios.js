// Instancias únicas del panel. Cliente API, endpoints, sesión y controlador de
// auth vienen de @rv/client: es el mismo código que usa la app móvil.
import { createApiClient, createAuthController, createEndpoints, createSession } from '@rv/client';
import { API_URL } from './config';
import { crearAlmacenamientoDeSesion } from './almacenamiento';

export const session = createSession(crearAlmacenamientoDeSesion());
export const api = createApiClient({ baseUrl: API_URL, session });
export const endpoints = createEndpoints(api);
export const auth = createAuthController({ endpoints, session });
