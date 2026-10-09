// Eventos de salud agendados: consultas, estudios y análisis
const { notFound } = require('@rv/shared');
const appointments = require('../data/appointments');
const instances = require('../data/instances');

function createAppointmentService({ generation, now }) {
  async function create(userId, data) {
    const cita = await appointments.insert(userId, data);
    await generation.tryGenerateForUser(userId);
    return cita;
  }

  async function get(userId, id) {
    const cita = await appointments.findById(userId, id);
    if (!cita) throw notFound('Cita no encontrada');
    return cita;
  }

  function list(userId, range) {
    return appointments.listByUser(userId, range);
  }

  // Reprogramar o cambiar de estado rehace los avisos pendientes
  async function update(userId, id, data) {
    const cita = await appointments.update(userId, id, data);
    if (!cita) throw notFound('Cita no encontrada');
    await instances.deleteFuturePending('cita', id, now());
    await generation.tryGenerateForUser(userId);
    return cita;
  }

  async function cancel(userId, id) {
    const cita = await appointments.update(userId, id, { estado: 'cancelada' });
    if (!cita) throw notFound('Cita no encontrada');
    await instances.deleteFuturePending('cita', id, now());
    return cita;
  }

  return { create, get, list, update, cancel };
}

module.exports = { createAppointmentService };
