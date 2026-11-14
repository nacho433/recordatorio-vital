// Controles de presión (Fase 6R.6a): cuándo recordarle a la persona que se
// mida. La frecuencia la indica el médico y la carga la persona o un
// acompañante con gestion_completa (lo decide el gateway); el sistema nunca la
// sugiere ni la valida clínicamente (regla 7.1). creado_por sale del JWT.
const { notFound } = require('@rv/shared');
const controles = require('../data/controles');
const instances = require('../data/instances');

const TIPO = 'medicion_presion';

// La frecuencia se guarda completa: el parámetro del otro tipo queda en NULL (CHECK)
function normalizarFrecuencia(data) {
  if (data.frecuencia_tipo === 'cada_n_dias') return { ...data, dias_semana: null };
  if (data.frecuencia_tipo === 'dias_semana') return { ...data, cada_n_dias: null };
  return data;
}

function createControlService({ generation, now }) {
  async function create(userId, creadoPor, data) {
    const control = await controles.insert(userId, creadoPor, normalizarFrecuencia(data));
    await generation.tryGenerateForUser(userId);
    return control;
  }

  async function get(userId, id) {
    const control = await controles.findById(userId, id);
    if (!control) throw notFound('Control de presión no encontrado');
    return control;
  }

  function list(userId, opts) {
    return controles.listByUser(userId, opts);
  }

  // Un cambio de hora o de frecuencia descarta las instancias futuras pendientes
  // y regenera con la configuración nueva (igual que los remedios)
  async function update(userId, id, data) {
    const control = await controles.update(userId, id, normalizarFrecuencia(data));
    if (!control) throw notFound('Control de presión no encontrado');
    await instances.deleteFuturePending(TIPO, id, now());
    await generation.tryGenerateForUser(userId);
    return control;
  }

  // Baja lógica: se conserva el historial de mediciones hechas o no
  async function deactivate(userId, id) {
    if (!(await controles.update(userId, id, { activo: false }))) throw notFound('Control de presión no encontrado');
    await instances.deleteFuturePending(TIPO, id, now());
  }

  return { create, get, list, update, deactivate };
}

module.exports = { createControlService };
