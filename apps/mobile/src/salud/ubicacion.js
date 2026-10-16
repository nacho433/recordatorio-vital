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
  return Promise.race([promesa, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);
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
