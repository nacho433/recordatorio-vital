// Medicamentos y sus horarios. El sistema solo registra lo que indicó el
// médico: no sugiere ni valida dosis (regla 7.1).
const { notFound, withTransaction } = require('@rv/shared');
const medications = require('../data/medications');
const instances = require('../data/instances');

function createMedicationService({ generation, now }) {
  async function create(userId, data) {
    const { horarios, ...med } = data;
    const id = await withTransaction(async (client) => {
      const medId = await medications.insert(client, userId, med);
      await medications.replaceSchedules(client, medId, horarios);
      return medId;
    });
    await generation.tryGenerateForUser(userId);
    return medications.findById(userId, id);
  }

  async function get(userId, id) {
    const med = await medications.findById(userId, id);
    if (!med) throw notFound('Medicamento no encontrado');
    return med;
  }

  function list(userId, opts) {
    return medications.listByUser(userId, opts);
  }

  // Cambios de datos u horarios: se descartan las instancias futuras pendientes
  // y se regeneran con la configuración nueva
  async function update(userId, id, data) {
    const { horarios, ...fields } = data;
    await withTransaction(async (client) => {
      const current = await medications.findById(userId, id, client);
      if (!current) throw notFound('Medicamento no encontrado');
      await medications.update(client, userId, id, fields);
      if (horarios) await medications.replaceSchedules(client, id, horarios);
    });
    await instances.deleteFuturePending('medicacion', id, now());
    await generation.tryGenerateForUser(userId);
    return medications.findById(userId, id);
  }

  // Baja lógica: se conserva el historial de adherencia
  async function deactivate(userId, id) {
    if (!(await medications.setActive(userId, id, false))) throw notFound('Medicamento no encontrado');
    await instances.deleteFuturePending('medicacion', id, now());
  }

  return { create, get, list, update, deactivate };
}

module.exports = { createMedicationService };
