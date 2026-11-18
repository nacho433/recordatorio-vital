// Instancias únicas de la respuesta a pedidos de ubicación (Fase 6U.4a).
// Para pasar al receptor nativo, solo cambia receptorUbicacion (ver ./receptor.js).
import { AppState } from 'react-native';
import { getDb } from '../db/database';
import { endpoints } from '../services';
import { estadoPermisoUbicacion, posicionParaPedido } from '../salud/ubicacion';
import { crearDiario } from './diario';
import { crearReceptorExpo } from './receptor';
import { crearRespuestaUbicacion } from './respuesta';

export const diarioUbicacion = crearDiario({ getDb });

const respuesta = crearRespuestaUbicacion({
  obtenerPosicion: () => posicionParaPedido(),
  enviar: (pos, obtenidaEn, pedidoId) => endpoints.enviarUbicacion(pos, obtenidaEn, pedidoId),
  leerPermiso: estadoPermisoUbicacion,
  diario: diarioUbicacion,
});

// 'active' con la app abierta; 'background' (o sin estado) en segundo plano o cerrada
export const receptorUbicacion = crearReceptorExpo({
  respuesta,
  diario: diarioUbicacion,
  estadoApp: () => AppState.currentState ?? 'sin_ui',
});
