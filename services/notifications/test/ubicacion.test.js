// Fase 6U.3: pedido de ubicación del teléfono (push de datos + aviso a la persona)
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { EVENTS } = require('@rv/shared');
const { createFcmPushProvider } = require('../src/services/pushProvider');
const { setup, reset, teardown, newUser, createContext, addAdult, addToken, logOf, envelope, silent } = require('./helpers');

let ctx;
before(setup);
beforeEach(async () => {
  await reset();
  ctx = createContext();
});
after(teardown);

// Acompañante registrado en el auth falso (para el nombre del aviso)
function acompanante(nombre = 'Juan Pérez', puede_ver_ubicacion = true) {
  const c = newUser('cuidador');
  ctx.users.set(c.id, { id: c.id, nombre_completo: nombre, rol: 'cuidador', cuidadores: [] });
  return { ...c, puede_ver_ubicacion };
}
const pedido = (adulto, juan, extra = {}) => envelope(EVENTS.UBICACION_SOLICITADA, {
  user_id: adulto.id, pedido_id: crypto.randomUUID(), motivo: 'pedido', solicitado_por: juan.id, ...extra,
});

test('pedido manual: despierta al teléfono con datos y le avisa a la persona quién consultó', async () => {
  const juan = acompanante();
  const adulto = addAdult(ctx, { cuidadores: [juan] });
  await addToken(adulto.id, 'telefono-rosa');
  const ev = pedido(adulto, juan);

  await ctx.escalation.handleEvent(ev);

  assert.equal(ctx.datos.length, 1);
  assert.deepEqual(ctx.datos[0].data, { tipo: 'pedir_ubicacion', pedido_id: ev.payload.pedido_id, motivo: 'pedido' });
  assert.deepEqual(ctx.datos[0].tokens.map((t) => t.push_token), ['telefono-rosa']);
  assert.equal(ctx.sends.length, 1);
  assert.equal(ctx.sends[0].titulo, 'Consultaron tu ubicación');
  assert.equal(ctx.sends[0].cuerpo, 'Juan Pérez consultó tu ubicación.');
  // no es un aviso de escalamiento: no entra al log de los acompañantes
  assert.deepEqual(await logOf(juan.id), []);
  assert.deepEqual(await logOf(adulto.id), []);
});

test('caída: despierta al teléfono sin avisar a la persona (excepción de emergencia)', async () => {
  const juan = acompanante('Juan Pérez', false); // sin el permiso: igual se pide (excepción de emergencia)
  const adulto = addAdult(ctx, { cuidadores: [juan] });
  await addToken(adulto.id);
  await ctx.escalation.handleEvent(envelope(EVENTS.UBICACION_SOLICITADA, {
    user_id: adulto.id, pedido_id: crypto.randomUUID(), motivo: 'caida', fall_event_id: crypto.randomUUID(),
  }));
  assert.equal(ctx.datos.length, 1);
  assert.equal(ctx.datos[0].data.motivo, 'caida');
  assert.equal(ctx.sends.length, 0);
});

test('si el acompañante perdió el permiso antes del evento, no se despierta al teléfono ni se avisa', async () => {
  const juan = acompanante('Juan Pérez', false);
  const adulto = addAdult(ctx, { cuidadores: [juan] });
  await addToken(adulto.id);
  await ctx.escalation.handleEvent(pedido(adulto, juan));
  assert.equal(ctx.datos.length, 0);
  assert.equal(ctx.sends.length, 0);
});

test('un desconocido (no es acompañante) no despierta al teléfono', async () => {
  const adulto = addAdult(ctx, { cuidadores: [] });
  await addToken(adulto.id);
  await ctx.escalation.handleEvent(pedido(adulto, acompanante()));
  assert.equal(ctx.datos.length, 0);
});

test('el reproceso del mismo pedido no repite el push ni el aviso', async () => {
  const juan = acompanante();
  const adulto = addAdult(ctx, { cuidadores: [juan] });
  await addToken(adulto.id);
  const ev = pedido(adulto, juan);
  await ctx.escalation.handleEvent(ev);
  await ctx.escalation.handleEvent(ev);
  assert.equal(ctx.datos.length, 1);
  assert.equal(ctx.sends.length, 1);
});

test('si auth no responde, lanza para que el bus reintente (y el reintento sí avisa)', async () => {
  const juan = acompanante();
  const adulto = addAdult(ctx, { cuidadores: [juan] });
  await addToken(adulto.id);
  const ev = pedido(adulto, juan);
  ctx.auth.down = true;
  await assert.rejects(ctx.escalation.handleEvent(ev), { code: 'SERVICE_UNAVAILABLE' });
  ctx.auth.down = false;
  await ctx.escalation.handleEvent(ev);
  assert.equal(ctx.datos.length, 1);
});

test('fcm: el push de datos no lleva bloque visible, tiene prioridad alta y vence a los 5 minutos', async () => {
  const calls = [];
  const fcm = createFcmPushProvider({
    logger: silent,
    messaging: {
      async sendEachForMulticast(msg) {
        calls.push(msg);
        return { responses: msg.tokens.map(() => ({ success: true })), successCount: msg.tokens.length, failureCount: 0 };
      },
    },
  });
  const res = await fcm.sendData({ tokens: [{ plataforma: 'android', push_token: 't1' }], data: { tipo: 'pedir_ubicacion', pedido_id: 'p1', extra: null } });
  assert.deepEqual(res, { estado_entrega: 'enviado', tokensInvalidos: [] });
  const [msg] = calls;
  assert.equal(msg.notification, undefined);
  assert.equal(msg.android.notification, undefined);
  assert.deepEqual(msg.data, { tipo: 'pedir_ubicacion', pedido_id: 'p1' });
  assert.deepEqual(msg.android, { priority: 'high', ttl: 300000 });
});

test('fcm: el push de datos sin dispositivos no llama a FCM', async () => {
  let llamado = false;
  const fcm = createFcmPushProvider({ logger: silent, messaging: { async sendEachForMulticast() { llamado = true; } } });
  const res = await fcm.sendData({ tokens: [], data: {} });
  assert.equal(res.estado_entrega, 'fallido');
  assert.equal(llamado, false);
});
