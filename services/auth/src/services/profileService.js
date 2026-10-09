// Perfil de accesibilidad: en esta fase solo se persiste.
// Las reglas del motor de accesibilidad llegan en la Fase 8.
const { notFound } = require('@rv/shared');
const profiles = require('../data/profiles');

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

module.exports = { get, put };
