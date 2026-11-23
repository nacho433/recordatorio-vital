// Publicación de eventos de reminders en el bus (catálogo en @rv/shared/events)
const { EVENTS } = require('@rv/shared');

function createPublisher(bus) {
  return {
    tomaConfirmada: (inst, { estado_anterior }) => bus.publish(EVENTS.TOMA_CONFIRMADA, {
      instance_id: inst.id,
      user_id: inst.user_id,
      medication_id: inst.origen_id,
      programado_para: inst.programado_para,
      confirmado_en: inst.confirmado_en,
      canal: inst.canal_confirmacion,
      estado_anterior,
    }),
    tomaOmitida: (inst) => bus.publish(EVENTS.TOMA_OMITIDA, {
      instance_id: inst.id,
      user_id: inst.user_id,
      medication_id: inst.origen_id,
      programado_para: inst.programado_para,
    }),
    citaProxima: (n) => bus.publish(EVENTS.CITA_PROXIMA, {
      instance_id: n.id,
      user_id: n.user_id,
      appointment_id: n.origen_id,
      titulo: n.titulo,
      categoria: n.categoria,
      lugar: n.lugar,
      fecha_hora: n.fecha_hora,
      anticipacion_horas: Math.round((n.fecha_hora - n.programado_para) / 3600000),
      // exacta: el aviso de 30 min redondeado a horas diría "en 1 h"
      anticipacion_minutos: Math.round((n.fecha_hora - n.programado_para) / 60000),
    }),
  };
}

module.exports = { createPublisher };
