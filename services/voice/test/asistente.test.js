// Asistente conversacional (Fase 7.6): defensa en dos capas, privacidad y
// límites. El SDK de Claude se reemplaza por un doble: los tests no gastan ni
// necesitan la clave.
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const request = require('supertest');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'secreto-de-test';
const { setupTestDb, truncate } = require('@rv/shared/testing/db');
const { getPool, closePool, JWT_ISSUER } = require('@rv/shared');
const { createApp } = require('../src/app');
const { clasificar, RESPUESTAS } = require('../src/asistente/filtro');
const { createAsistente, MENSAJES, MODELO } = require('../src/asistente/servicio');

before(() => setupTestDb([{ schema: 'voice', dir: path.join(__dirname, '..', 'migrations') }]));
beforeEach(() => truncate(getPool(), ['voice.voice_interactions']));
after(closePool);

function usuario(rol = 'adulto_mayor') {
  const id = crypto.randomUUID();
  const token = jwt.sign({ rol }, process.env.JWT_SECRET, { issuer: JWT_ISSUER, subject: id, expiresIn: '5m' });
  return { id, h: { Authorization: `Bearer ${token}` } };
}

function redisFalso() {
  const m = new Map();
  return { m, incr: async (k) => { m.set(k, (m.get(k) ?? 0) + 1); return m.get(k); }, expire: async () => 1 };
}

// Doble del SDK: guarda los pedidos y responde lo que se le indique
function claudeFalso(respuesta = { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Hoy te toca el Enalapril a las 20:00.' }] }) {
  const pedidos = [];
  return {
    pedidos,
    messages: {
      create: async (p) => {
        pedidos.push(p);
        if (respuesta instanceof Error) throw respuesta;
        return respuesta;
      },
    },
  };
}

function logFalso() {
  const lineas = [];
  const guardar = (...a) => lineas.push(a.join(' '));
  return { lineas, error: guardar, warn: guardar, info: guardar };
}

const turno = (texto) => [{ rol: 'persona', texto }];
const TOMAS = [{ titulo: 'Enalapril 10 mg', hora: '20:00', estado: 'pendiente' }];

// --- Capa 1: filtro por reglas -------------------------------------------------

test('filtro: detecta emergencias', () => {
  for (const t of ['¡Me caí en el baño!', 'no puedo respirar', 'Tengo dolor de pecho', 'me desmayé recién', 'es una emergencia', 'No me puedo levantar']) {
    assert.equal(clasificar(t), 'emergencia', t);
  }
});

test('filtro: detecta consultas médicas', () => {
  for (const t of ['¿Cuántas pastillas tomo?', '¿Puedo dejar el enalapril?', 'me duele la cabeza', 'Cuál es la dosis?',
    '¿lo puedo mezclar con ibuprofeno?', 'tengo la presión alta?', '¿es grave?', '¿Para qué sirve este remedio?',
    'cuanto tengo que tomar', 'tengo fiebre', 'efectos secundarios']) {
    assert.equal(clasificar(t), 'medica', t);
  }
});

test('filtro: deja pasar lo que no es médico ni urgente', () => {
  for (const t of ['Hola, ¿cómo estás?', '¿Qué remedios tengo hoy?', '¿A qué hora me toca?', '¿Cómo confirmo una toma?', 'Gracias, querido']) {
    assert.equal(clasificar(t), null, t);
  }
});

test('filtro: "¿qué tengo...?" sobre la agenda pasa; "¿qué tengo?" a secas sigue siendo médica', () => {
  for (const t of ['¿Qué tengo que tomar hoy?', '¿Qué tengo hoy?', '¿Qué tengo mañana?', '¿Qué tengo esta semana?',
    '¿Qué tengo el martes?', '¿Qué tengo pendiente?', '¿Qué citas tengo esta semana?', '¿Tengo algún turno con el médico?']) {
    assert.equal(clasificar(t), null, t);
  }
  for (const t of ['¿Qué tengo?', '¿Qué tengo en el brazo?', 'doctor, ¿qué tengo?', '¿qué enfermedad tengo?']) {
    assert.equal(clasificar(t), 'medica', t);
  }
});

test('contexto: fecha de hoy, tomas de hoy y de mañana y citas de 7 días; nada más', async () => {
  const claude = claudeFalso();
  await createAsistente({ anthropic: claude, redis: redisFalso(), logger: logFalso() }).responder({
    userId: 'u1', nombre: 'Rosa', hoy: '2026-11-28', tomasHoy: TOMAS,
    tomasManana: [{ titulo: 'Omeprazol', hora: '08:00', estado: 'pendiente' }],
    citas: [{ titulo: 'Dentista', fecha: '2026-12-02', hora: '10:00' }],
    mensajes: turno('¿Tengo algún turno esta semana?'),
  });
  const sistema = claude.pedidos[0].system.map((b) => b.text).join('\n');
  assert.match(sistema, /Hoy es sábado 28 de noviembre\./);
  assert.match(sistema, /Tomas de hoy:\n- 20:00: Enalapril 10 mg \(pendiente\)/);
  assert.match(sistema, /Tomas de mañana:\n- 08:00: Omeprazol \(pendiente\)/);
  assert.match(sistema, /Citas de los próximos 7 días:\n- miércoles 2 de diciembre, 10:00: Dentista/);
  // lo que no está en los datos no se niega: se dice que no se puede ver
  assert.match(sistema, /Nunca digas que algo no existe solo porque no figura en esos datos/);
  // se lee en voz alta: texto plano, sin viñetas
  assert.match(sistema, /sin listas, viñetas, guiones/);
});

test('contexto vacío: lo dice explícitamente para cada parte', async () => {
  const claude = claudeFalso();
  await createAsistente({ anthropic: claude, redis: redisFalso(), logger: logFalso() }).responder({ userId: 'u1', mensajes: turno('Hola') });
  const sistema = claude.pedidos[0].system.map((b) => b.text).join('\n');
  assert.match(sistema, /No tiene tomas cargadas para hoy/);
  assert.match(sistema, /No tiene tomas cargadas para mañana/);
  assert.match(sistema, /No tiene citas cargadas en los próximos 7 días/);
  assert.doesNotMatch(sistema, /Hoy es/);
});

test('la emergencia tiene prioridad sobre la consulta médica', () => {
  assert.equal(clasificar('me caí y me duele la pierna'), 'emergencia');
});

// --- Servicio --------------------------------------------------------------------

test('consulta médica: deriva sin llamar al modelo ni contar en el límite', async () => {
  const claude = claudeFalso();
  const redis = redisFalso();
  const a = createAsistente({ anthropic: claude, redis, logger: logFalso() });
  const r = await a.responder({ userId: 'u1', mensajes: turno('¿Cuántas pastillas de enalapril tomo?') });
  assert.deepEqual(r, { respuesta: RESPUESTAS.medica, origen: 'derivacion' });
  assert.equal(claude.pedidos.length, 0);
  assert.equal(redis.m.size, 0);
});

test('emergencia: indica el botón Necesito ayuda, sin modelo', async () => {
  const claude = claudeFalso();
  const r = await createAsistente({ anthropic: claude, redis: redisFalso() }).responder({ userId: 'u1', mensajes: turno('me caí') });
  assert.equal(r.origen, 'derivacion');
  assert.match(r.respuesta, /Necesito ayuda/);
  assert.equal(claude.pedidos.length, 0);
});

test('conversación: Claude Haiku 5.5, esfuerzo bajo, prompt con las reglas y solo contexto mínimo', async () => {
  const claude = claudeFalso();
  const a = createAsistente({ anthropic: claude, redis: redisFalso(), logger: logFalso() });
  const mensajes = [
    { rol: 'asistente', texto: '¡Hola! ¿En qué te ayudo?' }, // la API exige empezar por la persona: se descarta
    { rol: 'persona', texto: 'Hola' },
    { rol: 'asistente', texto: 'Hola, Rosa.' },
    { rol: 'persona', texto: '¿Qué remedios tengo hoy?' },
  ];
  const r = await a.responder({ userId: 'id-que-no-debe-viajar', nombre: 'Rosa', tomasHoy: TOMAS, mensajes });
  assert.deepEqual(r, { respuesta: 'Hoy te toca el Enalapril a las 20:00.', origen: 'modelo' });

  const [p] = claude.pedidos;
  assert.equal(p.model, MODELO);
  assert.equal(MODELO, 'claude-haiku-5-5');
  assert.equal(p.max_tokens, 400);
  assert.deepEqual(p.output_config, { effort: 'low' });
  const sistema = p.system.map((b) => b.text).join('\n');
  assert.match(sistema, /No diagnosticás/);
  assert.match(sistema, /consulte con su médico/);
  assert.match(sistema, /nunca digas que hiciste algo/);
  assert.match(sistema, /se llama Rosa/);
  assert.match(sistema, /20:00: Enalapril 10 mg \(pendiente\)/);
  assert.deepEqual(p.messages.map((m) => m.role), ['user', 'assistant', 'user']);
  // privacidad: el ID de la persona nunca viaja a la API
  assert.doesNotMatch(JSON.stringify(p), /id-que-no-debe-viajar/);
});

test('rechazo del modelo o respuesta cortada: mensaje seguro, nunca algo a medias', async () => {
  for (const stop of ['refusal', 'max_tokens']) {
    const claude = claudeFalso({ stop_reason: stop, content: [{ type: 'text', text: 'Respuesta a medi' }] });
    const r = await createAsistente({ anthropic: claude, redis: redisFalso(), logger: logFalso() })
      .responder({ userId: 'u1', mensajes: turno('Contame algo') });
    assert.deepEqual(r, { respuesta: MENSAJES.seguro, origen: 'derivacion' }, stop);
  }
});

test('solo se toma el texto (no los bloques de razonamiento)', async () => {
  const claude = claudeFalso({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Hola.' }] });
  const r = await createAsistente({ anthropic: claude, redis: redisFalso() }).responder({ userId: 'u1', mensajes: turno('Hola') });
  assert.equal(r.respuesta, 'Hola.');
});

test('límite diario por persona', async () => {
  const claude = claudeFalso();
  const a = createAsistente({ anthropic: claude, redis: redisFalso(), limiteDiario: 2, logger: logFalso() });
  assert.equal((await a.responder({ userId: 'u1', mensajes: turno('Hola') })).origen, 'modelo');
  assert.equal((await a.responder({ userId: 'u1', mensajes: turno('Hola') })).origen, 'modelo');
  assert.deepEqual(await a.responder({ userId: 'u1', mensajes: turno('Hola') }), { respuesta: MENSAJES.limite, origen: 'limite' });
  assert.equal((await a.responder({ userId: 'otra', mensajes: turno('Hola') })).origen, 'modelo'); // es por persona
  assert.equal(claude.pedidos.length, 3);
});

test('sin clave o con la API caída: "no disponible", y el log nunca lleva el texto', async () => {
  const log = logFalso();
  assert.equal((await createAsistente({ anthropic: null, redis: redisFalso() }).responder({ userId: 'u1', mensajes: turno('Hola') })).origen, 'sin_servicio');
  const caida = claudeFalso(Object.assign(new Error('connection reset'), { name: 'APIConnectionError' }));
  const r = await createAsistente({ anthropic: caida, redis: redisFalso(), logger: log })
    .responder({ userId: 'u1', nombre: 'Rosa', mensajes: turno('Contame un secreto muy personal') });
  assert.deepEqual(r, { respuesta: MENSAJES.sin_servicio, origen: 'sin_servicio' });
  assert.ok(log.lineas.length > 0);
  assert.ok(log.lineas.every((l) => !/secreto|personal|Rosa/.test(l)));
});

// --- Endpoint --------------------------------------------------------------------

const asistenteFalso = { pedidos: [], async responder(p) { this.pedidos.push(p); return { respuesta: 'Hola.', origen: 'modelo' }; } };
const app = createApp({ asistente: asistenteFalso });
const cuerpo = (extra = {}) => ({ nombre: 'Rosa', tomas_hoy: TOMAS, mensajes: turno('Hola'), ...extra });

test('endpoint: solo el adulto mayor, con el user_id del JWT', async () => {
  assert.equal((await request(app).post('/voice/asistente').send(cuerpo())).status, 401);
  assert.equal((await request(app).post('/voice/asistente').set(usuario('cuidador').h).send(cuerpo())).status, 403);
  const u = usuario();
  const res = await request(app).post('/voice/asistente').set(u.h).send(cuerpo());
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { respuesta: 'Hola.', origen: 'modelo' });
  assert.equal(asistenteFalso.pedidos.at(-1).userId, u.id);
});

test('endpoint: pasa la fecha, las tomas de mañana y las citas al asistente', async () => {
  const citas = [{ titulo: 'Dentista', fecha: '2026-12-02', hora: '10:00' }];
  const tomasManana = [{ titulo: 'Omeprazol', hora: '08:00', estado: 'pendiente' }];
  const res = await request(app).post('/voice/asistente').set(usuario().h)
    .send(cuerpo({ hoy: '2026-11-28', tomas_manana: tomasManana, citas }));
  assert.equal(res.status, 200);
  assert.deepEqual(asistenteFalso.pedidos.at(-1), {
    userId: asistenteFalso.pedidos.at(-1).userId, nombre: 'Rosa', hoy: '2026-11-28',
    tomasHoy: TOMAS, tomasManana, citas, mensajes: turno('Hola'),
  });
  // sin los campos nuevos (app vieja) sigue funcionando: listas vacías
  await request(app).post('/voice/asistente').set(usuario().h).send(cuerpo()).expect(200);
  assert.deepEqual(asistenteFalso.pedidos.at(-1).citas, []);
});

test('endpoint: valida la entrada', async () => {
  const h = usuario().h;
  const casos = [
    cuerpo({ mensajes: [] }),
    cuerpo({ mensajes: Array.from({ length: 7 }, () => ({ rol: 'persona', texto: 'hola' })) }),
    cuerpo({ mensajes: [{ rol: 'persona', texto: 'x'.repeat(501) }] }),
    cuerpo({ mensajes: [{ rol: 'persona', texto: 'hola' }, { rol: 'asistente', texto: 'hola' }] }), // el último no es de la persona
    cuerpo({ tomas_hoy: [{ titulo: 'X', hora: '25:00', estado: 'pendiente' }] }),
    cuerpo({ user_id: 'otro' }), // campo no previsto
    cuerpo({ hoy: '28/11/2026' }),
    cuerpo({ citas: [{ titulo: 'Dentista', fecha: '2026-12-02', hora: '10:00', lugar: 'Consultorio' }] }), // solo título, fecha y hora
    cuerpo({ citas: [{ titulo: 'Dentista', fecha: '2026-12-02', hora: '10 hs' }] }),
    cuerpo({ citas: Array.from({ length: 11 }, () => ({ titulo: 'X', fecha: '2026-12-02', hora: '10:00' })) }),
    cuerpo({ tomas_manana: [{ titulo: 'X', hora: '08:00', estado: 'otro' }] }),
  ];
  for (const c of casos) assert.equal((await request(app).post('/voice/asistente').set(h).send(c)).status, 400);
});

test('endpoint: sin asistente configurado responde 503', async () => {
  const sin = createApp({ asistente: null });
  assert.equal((await request(sin).post('/voice/asistente').set(usuario().h).send(cuerpo())).status, 503);
});

test('no se guarda el texto de las conversaciones en la base', async () => {
  const a = createAsistente({ anthropic: claudeFalso(), redis: redisFalso(), logger: logFalso() });
  const conAsistente = createApp({ asistente: a });
  await request(conAsistente).post('/voice/asistente').set(usuario().h).send(cuerpo({ mensajes: turno('Un texto privado') }));
  const { rows } = await getPool().query("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'voice' AND data_type = 'text'");
  assert.equal(rows[0].n, 0); // el esquema voice no tiene columnas de texto libre
  const { rows: interacciones } = await getPool().query('SELECT count(*)::int AS n FROM voice.voice_interactions');
  assert.equal(interacciones[0].n, 0);
});
