// Vínculo activo del cuidador con una persona (o null). Define qué puede hacer:
// con 'gestion_completa' gestiona; con 'lectura' solo ve. El gateway lo vuelve
// a verificar en cada pedido: la interfaz solo evita ofrecer lo que no corresponde.
export async function buscarVinculo(endpoints, cuidadorId, adultoId) {
  const rels = await endpoints.relationships();
  return rels.find((r) => r.cuidador_id === cuidadorId && r.adulto_mayor_id === adultoId && r.estado === 'activo') ?? null;
}

export const puedeGestionar = (rel) => rel?.nivel_permiso === 'gestion_completa';
