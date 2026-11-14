// Materializa reminder_instances dentro de una ventana móvil (por defecto 48 h).
// Es idempotente: se puede correr las veces que haga falta.
// Las instancias son la base del feed (que la app usa para programar
// notificaciones locales offline) y del registro de adherencia.
const medications = require('../data/medications');
const appointments = require('../data/appointments');
const instances = require('../data/instances');
const controles = require('../data/controles');
const { medicationOccurrences, controlOccurrences, appointmentNotices } = require('./schedule');

function createGenerationService({ authClient, now, horizonH = 48, logger = console }) {
  async function generateForUser(userId) {
    const from = now();
    const to = new Date(from.getTime() + horizonH * 3600 * 1000);
    const rows = [];

    const schedules = await medications.activeSchedulesByUser(userId);
    // Controles de presión (6R.6a): mismo recorrido de días y misma zona de auth
    const controlesActivos = await controles.activeByUser(userId);
    if (schedules.length || controlesActivos.length) {
      const { zona_horaria } = await authClient.getUser(userId);
      for (const s of schedules) {
        for (const at of medicationOccurrences(s, zona_horaria, from, to)) {
          rows.push({ user_id: userId, tipo_origen: 'medicacion', origen_id: s.medication_id, programado_para: at });
        }
      }
      for (const c of controlesActivos) {
        for (const at of controlOccurrences(c, zona_horaria, from, to)) {
          rows.push({ user_id: userId, tipo_origen: 'medicion_presion', origen_id: c.id, programado_para: at });
        }
      }
    }

    // El aviso de 24 h de una cita cae dentro de la ventana si la cita está a menos de horizonH + 24 h
    const citas = await appointments.upcomingByUser(userId, from, new Date(to.getTime() + 24 * 3600 * 1000));
    for (const c of citas) {
      for (const at of appointmentNotices(c.fecha_hora, from, to)) {
        rows.push({ user_id: userId, tipo_origen: 'cita', origen_id: c.id, programado_para: at });
      }
    }

    return instances.insertMany(rows);
  }

  // Versión tolerante a fallos para usar tras un alta o edición: si auth no
  // responde, el job periódico completará la generación más tarde
  async function tryGenerateForUser(userId) {
    try {
      await generateForUser(userId);
    } catch (err) {
      logger.error(`[reminders] generación diferida para ${userId}:`, err.message);
    }
  }

  async function generateAll() {
    const ids = new Set([
      ...(await medications.usersWithActiveMedication()),
      ...(await controles.usersWithActiveControl()),
      ...(await appointments.usersWithUpcoming(now())),
    ]);
    let created = 0;
    for (const id of ids) {
      try {
        created += await generateForUser(id);
      } catch (err) {
        logger.error(`[reminders] no se pudo generar para ${id}:`, err.message);
      }
    }
    return created;
  }

  return { generateForUser, tryGenerateForUser, generateAll };
}

module.exports = { createGenerationService };
