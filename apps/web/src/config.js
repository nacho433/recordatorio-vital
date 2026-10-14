// URL del gateway. En desarrollo, '/api' pasa por el proxy de Vite; en
// producción se define VITE_API_URL al compilar.
export const API_URL = import.meta.env.VITE_API_URL || '/api';
