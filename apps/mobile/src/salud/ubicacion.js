// Ubicación opcional del pedido de ayuda (expo-location).
// - El permiso se pide SOLO en la explicación inicial del botón, nunca en el
//   momento de la emergencia.
// - Al pedir ayuda, si no hay permiso o la posición tarda más de 3 s, la
//   caída sale sin ubicación: nunca se demora el aviso esperando el GPS.
import * as Location from 'expo-location';

export const ESPERA_MAX_MS = 3000;

export async function pedirPermiso() {
  try {
    const { granted } = await Location.requestForegroundPermissionsAsync();
    return granted;
  } catch {
    return false;
  }
}

function conTope(promesa, ms) {
  let timer;
  const tope = new Promise((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  return Promise.race([promesa, tope]).finally(() => clearTimeout(timer));
}

// Devuelve { lat, lon } o null. Nunca lanza.
export async function ubicacionActual({ esperaMaxMs = ESPERA_MAX_MS } = {}) {
  try {
    const { granted } = await Location.getForegroundPermissionsAsync();
    if (!granted) return null;
    const pos = await conTope(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
        .catch(() => Location.getLastKnownPositionAsync()),
      esperaMaxMs,
    );
    if (!pos?.coords) return null;
    return { lat: pos.coords.latitude, lon: pos.coords.longitude };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Fase 6U.4a: ubicación del teléfono para los acompañantes con permiso
// (docs/fase-6u-ubicacion.md). Para responder un pedido con la app cerrada,
// Android exige "Permitir todo el tiempo" (ACCESS_BACKGROUND_LOCATION).

// 'todo_el_tiempo' | 'solo_en_uso' | 'no'. Nunca lanza.
export async function estadoPermisoUbicacion() {
  try {
    const primerPlano = await Location.getForegroundPermissionsAsync();
    if (!primerPlano.granted) return 'no';
    const fondo = await Location.getBackgroundPermissionsAsync();
    return fondo.granted ? 'todo_el_tiempo' : 'solo_en_uso';
  } catch {
    return 'no';
  }
}

// Pide primero "mientras se usa" y después "todo el tiempo" (Android 11+ no lo
// ofrece en un diálogo: lleva a los ajustes de la app). Si ya no se puede volver
// a preguntar, abre los ajustes con abrirAjustes. Devuelve el estado final.
export async function pedirPermisoTodoElTiempo({ abrirAjustes } = {}) {
  try {
    const primerPlano = await Location.requestForegroundPermissionsAsync();
    if (!primerPlano.granted) {
      if (primerPlano.canAskAgain === false) await abrirAjustes?.();
      return estadoPermisoUbicacion();
    }
    const fondo = await Location.requestBackgroundPermissionsAsync();
    if (!fondo.granted && fondo.canAskAgain === false) await abrirAjustes?.();
  } catch {
    // se informa el estado tal cual quedó
  }
  return estadoPermisoUbicacion();
}

export const ESPERA_PEDIDO_MS = 20000;

function instanteDe(pos) {
  const ms = Number.isFinite(pos.timestamp) ? Math.min(pos.timestamp, Date.now()) : Date.now();
  return new Date(ms).toISOString();
}

// Posición para responder un pedido: la actual (hasta ~20 s) o, si no llega, la
// última conocida por el sistema, cada una con su hora real. null si no hay
// permiso o posición. Nunca lanza.
export async function posicionParaPedido({ esperaMaxMs = ESPERA_PEDIDO_MS } = {}) {
  try {
    const { granted } = await Location.getForegroundPermissionsAsync();
    if (!granted) return null;
    const actual = await conTope(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null),
      esperaMaxMs,
    );
    if (actual?.coords) {
      return { lat: actual.coords.latitude, lon: actual.coords.longitude, obtenida_en: instanteDe(actual), fuente: 'actual' };
    }
    const ultima = await Location.getLastKnownPositionAsync().catch(() => null);
    if (ultima?.coords) {
      return { lat: ultima.coords.latitude, lon: ultima.coords.longitude, obtenida_en: instanteDe(ultima), fuente: 'ultima_conocida' };
    }
    return null;
  } catch {
    return null;
  }
}
