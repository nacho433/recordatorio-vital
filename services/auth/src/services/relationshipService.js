// Vínculos cuidador–adulto mayor.
// El cuidador invita; el adulto mayor acepta y decide el nivel de permiso
// (preserva su autonomía); cualquiera de los dos puede revocar.
const { ROLES, notFound, conflict, forbidden } = require('@rv/shared');
const users = require('../data/users');
const relationships = require('../data/relationships');

async function invite(actor, { adulto_mayor_email, nivel_permiso }) {
  const adult = await users.findByEmailWithHash(adulto_mayor_email);
  if (!adult || adult.rol !== ROLES.ADULTO_MAYOR) {
    throw notFound('No existe un adulto mayor con ese email');
  }
  const rel = await relationships.upsertInvitation({
    adulto_mayor_id: adult.id,
    cuidador_id: actor.id,
    nivel_permiso,
  });
  if (!rel) throw conflict('Ya existe un vínculo pendiente o activo con esa persona');
  return rel;
}

// Busca el vínculo y verifica que el actor sea parte; si no, 404 (no revela existencia)
async function getOwned(actor, id, { soloAdulto = false } = {}) {
  const rel = await relationships.findById(id);
  const isAdult = rel && rel.adulto_mayor_id === actor.id;
  const isCaregiver = rel && rel.cuidador_id === actor.id;
  if (!rel || (soloAdulto ? !isAdult : !(isAdult || isCaregiver))) throw notFound('Vínculo no encontrado');
  return rel;
}

async function accept(actor, id, { nivel_permiso } = {}) {
  const rel = await getOwned(actor, id, { soloAdulto: true });
  if (rel.estado !== 'pendiente') throw conflict('El vínculo no está pendiente');
  return relationships.update(id, { estado: 'activo', nivel_permiso });
}

async function changePermission(actor, id, { nivel_permiso }) {
  const rel = await getOwned(actor, id, { soloAdulto: true });
  if (rel.estado === 'revocado') throw conflict('El vínculo está revocado');
  return relationships.update(id, { nivel_permiso });
}

async function revoke(actor, id) {
  const rel = await getOwned(actor, id);
  if (rel.estado === 'revocado') return rel;
  // Sin vínculo no hay permiso de ubicación: se apaga, con la procedencia de quien revocó
  if (rel.puede_ver_ubicacion) await relationships.setUbicacion(id, { puede_ver_ubicacion: false, consentimiento_por: actor.id });
  return relationships.update(id, { estado: 'revocado' });
}

// Fase 6U.1, permiso "Puede ver mi ubicación" (docs/fase-6u-ubicacion.md §4,
// política de autonomía primero). Lo pueden cambiar:
// - la propia persona, sobre cualquiera de sus vínculos; siempre puede revocarlo;
// - un acompañante con gestion_completa activo de esa persona, que la asiste
//   (sobre su propio vínculo o sobre el de otro acompañante).
// Nadie más: un acompañante con solo lectura, o ajeno, recibe 404 si no es parte
// del vínculo y 403 si es parte sin gestion_completa. La procedencia
// (consentimiento_por) sale del JWT, nunca del cuerpo.
async function changeUbicacion(actor, id, { puede_ver_ubicacion }) {
  const rel = await relationships.findById(id);
  if (!rel) throw notFound('Vínculo no encontrado');
  const esLaPersona = rel.adulto_mayor_id === actor.id;
  if (!esLaPersona) {
    const propio = await relationships.findActive(rel.adulto_mayor_id, actor.id);
    if (!propio) throw notFound('Vínculo no encontrado');
    if (propio.nivel_permiso !== 'gestion_completa') {
      throw forbidden('Solo la persona o un acompañante que puede ayudarla a cargar cambia este permiso');
    }
  }
  if (rel.estado !== 'activo') throw conflict('El vínculo no está activo');
  return relationships.setUbicacion(id, { puede_ver_ubicacion, consentimiento_por: actor.id });
}

function list(actor) {
  return relationships.listForUser(actor.id);
}

// Decisión de acceso que consulta el gateway:
// - cada usuario accede a sus propios datos;
// - un cuidador accede a los de un adulto mayor solo con vínculo activo,
//   y para escribir necesita nivel gestion_completa.
async function checkAccess({ actor, target, need }) {
  if (actor === target) return { allowed: true, motivo: 'propio' };
  const rel = await relationships.findActive(target, actor);
  if (!rel) return { allowed: false, motivo: 'sin_vinculo' };
  // Fase 6U.1: la ubicación exige su permiso propio, sea cual sea el nivel del vínculo
  if (need === 'ubicacion' && !rel.puede_ver_ubicacion) return { allowed: false, motivo: 'sin_permiso_ubicacion' };
  if (need === 'gestion_completa' && rel.nivel_permiso !== 'gestion_completa') {
    return { allowed: false, motivo: 'permiso_insuficiente' };
  }
  return { allowed: true, motivo: 'vinculo', nivel_permiso: rel.nivel_permiso };
}

async function getInternalUser(id) {
  const user = await users.findById(id);
  if (!user) throw notFound('Usuario no encontrado');
  const cuidadores = user.rol === ROLES.ADULTO_MAYOR ? await relationships.listActiveCaregivers(id) : [];
  return { id: user.id, nombre_completo: user.nombre_completo, rol: user.rol, zona_horaria: user.zona_horaria, cuidadores };
}

module.exports = { invite, accept, changePermission, changeUbicacion, revoke, list, checkAccess, getInternalUser };
