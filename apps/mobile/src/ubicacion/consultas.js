// Fase 6U.4b: "Quién consultó tu ubicación". Cruza la auditoría de health
// (pedidos de 30 días, sin coordenadas) con los nombres de los acompañantes.
import { endpoints as endpointsApp } from '../services';

// Función pura: pedidos de health + vínculos de auth → filas para la pantalla
export function armarConsultas(pedidos, vinculos) {
  const nombres = new Map(vinculos.map((v) => [v.cuidador_id, v.cuidador_nombre]));
  return pedidos.map((p) => ({
    id: p.id,
    motivo: p.motivo,
    quien: p.solicitado_por ? nombres.get(p.solicitado_por) ?? null : null,
    estado: p.estado,
    solicitado_en: p.solicitado_en,
  }));
}

export async function consultasDeUbicacion(usuarioId, { endpoints = endpointsApp } = {}) {
  const [pedidos, vinculos] = await Promise.all([endpoints.pedidosUbicacion(usuarioId), endpoints.relationships()]);
  return armarConsultas(pedidos, vinculos);
}
