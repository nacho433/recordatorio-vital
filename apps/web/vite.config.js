// Vite: en desarrollo, /api se reenvía al gateway (sin CORS) y /socket.io
// también, para el tiempo real (etapa 4.4). En producción el panel llama al
// gateway por VITE_API_URL y el gateway habilita el origen con CORS_ORIGIN.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const GATEWAY = process.env.GATEWAY_URL || 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  resolve: {
    // Una sola instancia de React aunque el paquete compartido también lo importe
    dedupe: ['react', 'react-dom'],
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: GATEWAY, changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, '') },
      '/socket.io': { target: GATEWAY, ws: true, changeOrigin: true },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/testing/setup.js'],
  },
});
