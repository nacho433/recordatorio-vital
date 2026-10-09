// Feed de recordatorios y confirmación de tomas
const { AppError, notFound, conflict, withTransaction } = require('@rv/shared');
const instances = require('../data/instances');

const DEFAULT_PAST_H = 12;
const DEFAULT_FUTURE_H = 48;
const MAX_RANGE_DAYS = 31;
const CLOCK_SKEW_MS = 5 * 60 * 1000;

function createInstanceService({ publisher, now, logger = console }) {
  function feed(userId, { from, to } = {}) {
    const t = now().getTime();
    const f = from ?? new Date(t - DEFAULT_PAST_H * 3600 * 1000);
    const e = to ?? new Date(t + DEFAULT_FUTURE_H * 3600 * 1000);
    if (e < f) throw new AppError('VALIDATION_ERROR', '"to" debe ser posterior a "from"', 400);
    if (e - f > MAX_RANGE_DAYS * 24 * 3600 * 1000) {
      throw new AppError('VALIDATION_ERROR', `El rango máximo es de ${MAX_RANGE_DAYS} días`, 400);
    }
    return instances.feed(userId, f, e);
  }

  // Idempotente: confirmar dos veces devuelve lo mismo y publica una sola vez.
  // Acepta el instante del dispositivo (confirmaciones hechas sin conexión) y
  // también confirmaciones tardías de tomas que el job ya había marcado omitidas.
  async function confirm(userId, id, { canal, confirmado_en }) {
    const ts = confirmado_en ?? now();
    if (ts.getTime() > now().getTime() + CLOCK_SKEW_MS) {
      throw new AppError('VALIDATION_ERROR', 'confirmado_en no puede estar en el futuro', 400);
    }

    const result = await withTransaction(async (client) => {
      const inst = await instances.findForUpdate(client, userId, id);
      if (!inst) throw notFound('Recordatorio no encontrado');
      if (inst.tipo_origen !== 'medicacion') throw conflict('Solo se confirman tomas de medicación');
      if (inst.estado === 'confirmado') return { inst, changed: false };
      const updated = await instances.markConfirmed(client, id, { confirmado_en: ts, canal });
      return { inst: updated, changed: true, estado_anterior: inst.estado };
    });

    if (result.changed) {
      try {
        await publisher.tomaConfirmada(result.inst, { estado_anterior: result.estado_anterior });
      } catch (err) {
        // La confirmación ya quedó registrada: el evento no debe revertirla
        logger.error('[reminders] no se pudo publicar toma_confirmada:', err.message);
      }
    }
    return result.inst;
  }

  return { feed, confirm };
}

module.exports = { createInstanceService };
