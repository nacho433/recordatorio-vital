// Fase 6U.4a: diario local de diagnóstico de las respuestas a pedidos de ubicación.
// Solo en el teléfono (sync_meta), las últimas 50, sin coordenadas. Se borra al
// cerrar sesión junto con el resto de sync_meta.
import { CLAVES, escribir, leer } from '../db/metaRepo';

export const MAX_ENTRADAS = 50;

export function crearDiario({ getDb }) {
  async function leerTodo() {
    try {
      const lista = JSON.parse((await leer(await getDb(), CLAVES.DIARIO_UBICACION)) ?? '[]');
      return Array.isArray(lista) ? lista : [];
    } catch {
      return [];
    }
  }

  return {
    // la más reciente primero
    leer: leerTodo,
    async anotar(entrada) {
      const lista = [entrada, ...(await leerTodo())].slice(0, MAX_ENTRADAS);
      await escribir(await getDb(), CLAVES.DIARIO_UBICACION, JSON.stringify(lista));
    },
    async vaciar() {
      await escribir(await getDb(), CLAVES.DIARIO_UBICACION, '[]');
    },
  };
}
