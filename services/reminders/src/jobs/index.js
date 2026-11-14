// Jobs periódicos de reminders (setInterval: asume una sola instancia del
// servicio; el índice único evita duplicados si se corrieran dos a la vez).
// - generación: materializa instancias de la ventana móvil
// - omisión: tomas vencidas sin confirmar → omitido + reminders.toma_omitida
// - citas: avisos de cita cuyo momento llegó → reminders.cita_proxima
const instances = require('../data/instances');
const { VIGENTES } = require('../data/appointments');

// Ventana de un control de presión (6R.6a, A1): una lectura con medido_en desde
// 60 min antes hasta 4 h después de la hora lo cumple. Al cerrarse, el control
// sin medición pasa a omitido. Los mismos valores que VENTANA_MEDICION de @rv/client.
const VENTANA_MEDICION_DESPUES_MIN = 240;

function createJobs({ generation, publisher, now, omissionMinutes = 60, logger = console }) {
  // Ramifica por tipo_origen (6R.6a, A2): las tomas vencidas publican
  // toma_omitida (escalamiento y prediction); los controles de presión vencidos
  // pasan a omitido EN SILENCIO, sin ningún evento
  async function runOmission() {
    const omitted = await instances.markOmitted(now(), omissionMinutes);
    for (const inst of omitted) {
      try {
        await publisher.tomaOmitida(inst);
      } catch (err) {
        logger.error('[reminders] no se pudo publicar toma_omitida:', err.message);
      }
    }
    await instances.markMedicionesVencidas(now(), VENTANA_MEDICION_DESPUES_MIN);
    return omitted.length;
  }

  async function runAppointmentNotices() {
    const due = await instances.takeDueAppointmentNotices(now());
    let published = 0;
    for (const n of due) {
      // Si el servicio estuvo caído y la cita ya pasó, el aviso no tiene sentido
      if (!VIGENTES.includes(n.estado_cita) || n.fecha_hora <= now()) continue;
      try {
        await publisher.citaProxima(n);
        published += 1;
      } catch (err) {
        logger.error('[reminders] no se pudo publicar cita_proxima:', err.message);
      }
    }
    return published;
  }

  const timers = [];

  // Evita que una corrida lenta se superponga con la siguiente
  function every(ms, name, fn) {
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        await fn();
      } catch (err) {
        logger.error(`[reminders] job ${name} falló:`, err.message);
      } finally {
        running = false;
      }
    };
    tick();
    timers.push(setInterval(tick, ms));
  }

  function start({ generationMs = 15 * 60 * 1000, checkMs = 60 * 1000 } = {}) {
    every(generationMs, 'generacion', generation.generateAll);
    every(checkMs, 'omision', runOmission);
    every(checkMs, 'citas', runAppointmentNotices);
  }

  function stop() {
    timers.splice(0).forEach(clearInterval);
  }

  return { runGeneration: generation.generateAll, runOmission, runAppointmentNotices, start, stop };
}

module.exports = { createJobs, VENTANA_MEDICION_DESPUES_MIN };
