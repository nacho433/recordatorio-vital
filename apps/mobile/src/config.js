// Configuración de la app. EXPO_PUBLIC_API_URL apunta al gateway; en
// desarrollo es la IP de la PC en la red local (p. ej. http://192.168.0.61:3000).
// El emulador de Android ve a la PC como 10.0.2.2.
export const API_URL = process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:3000';
