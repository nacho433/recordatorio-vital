// Perfil de accesibilidad (auth.accessibility_profiles). El motor de
// accesibilidad corre en el teléfono (Fase 8); acá se persiste y, desde la
// 8.3, el acompañante puede verlo y (con gestion_completa) cambiarlo.
const { notFound, forbidden } = require('@rv/shared');
const profiles = require('../data/profiles');
const { checkAccess } = require('./relationshipService');

// NUMERIC llega como texto desde pg
const normalize = (p) => ({ ...p, escala_fuente: Number(p.escala_fuente) });

async function get(userId) {
  const p = await profiles.findByUser(userId);
  if (!p) throw notFound('Perfil de accesibilidad no encontrado');
  return normalize(p);
}

async function put(userId, data) {
  return normalize(await profiles.upsert(userId, data));
}

// Perfil de otra persona (Fase 8.3, panel). El gateway ya controla el vínculo;
// auth lo reverifica (defensa en profundidad). Un cambio hecho por otra persona
// cuenta siempre como ajuste manual, así el motor de sugerencias no lo pisa. La
// persona siempre puede volver a cambiarlo desde su teléfono.
async function getDe(actorId, userId) {
  if (!(await checkAccess({ actor: actorId, target: userId, need: 'lectura' })).allowed) throw forbidden();
  return get(userId);
}

async function putDe(actorId, userId, data) {
  if (!(await checkAccess({ actor: actorId, target: userId, need: 'gestion_completa' })).allowed) throw forbidden();
  await get(userId); // 404 si no existe
  return put(userId, actorId === userId ? data : { ...data, ajuste_manual: true });
}

module.exports = { get, put, getDe, putDe };
