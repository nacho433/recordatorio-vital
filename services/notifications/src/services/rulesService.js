// Reglas de escalamiento propias de un adulto mayor, administradas desde el
// panel por un cuidador con permiso gestion_completa (lo verifica el gateway).
// Opera sobre notifications.escalation_rules de la Fase 2.5, sin columnas nuevas:
// id, user_id, condicion, demora_minutos, accion.
const { AppError, notFound } = require('@rv/shared');
const rules = require('../data/escalationRules');

// Las caídas no se personalizan: siempre usan la regla global (aviso inmediato
// a los cuidadores). Una regla propia reemplazaría a la global y podría
// demorar o desviar una alerta de emergencia.
const CONDICIONES_EDITABLES = ['toma_omitida', 'cita_proxima'];
const ACCIONES = ['notificar_usuario', 'notificar_cuidadores'];

function createRulesService({ authClient }) {
  // Las reglas son de adultos mayores: describen a quién avisar sobre sus tomas y citas
  async function asegurarAdultoMayor(userId) {
    const usuario = await authClient.getUser(userId);
    if (usuario.rol !== 'adulto_mayor') {
      throw new AppError('VALIDATION_ERROR', 'Las reglas de aviso se configuran solo para adultos mayores', 400);
    }
  }

  async function listar(userId) {
    await asegurarAdultoMayor(userId);
    const [propias, globales] = await Promise.all([rules.listForUser(userId), rules.listGlobal()]);
    return { propias, globales };
  }

  async function crear(userId, regla) {
    await asegurarAdultoMayor(userId);
    return rules.insert(userId, regla);
  }

  async function actualizar(userId, id, regla) {
    const r = await rules.update(userId, id, regla);
    if (!r) throw notFound('Regla no encontrada');
    return r;
  }

  async function eliminar(userId, id) {
    if (!(await rules.remove(userId, id))) throw notFound('Regla no encontrada');
  }

  return { listar, crear, actualizar, eliminar };
}

module.exports = { createRulesService, CONDICIONES_EDITABLES, ACCIONES };
