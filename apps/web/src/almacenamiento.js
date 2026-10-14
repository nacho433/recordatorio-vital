// Adaptador de sessionStorage con la misma interfaz async que expo-secure-store,
// para usar la sesión compartida de @rv/client en el navegador.
// sessionStorage se borra al cerrar la pestaña: en una PC compartida la sesión
// no queda abierta. (Una cookie httpOnly protegería mejor contra XSS, pero
// requiere cambiar el servicio auth; queda como mejora.)
export function crearAlmacenamientoDeSesion(storage = globalThis.sessionStorage) {
  return {
    getItemAsync: async (k) => storage.getItem(k),
    setItemAsync: async (k, v) => { storage.setItem(k, v); },
    deleteItemAsync: async (k) => { storage.removeItem(k); },
  };
}
