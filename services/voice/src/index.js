const { Redis } = require('ioredis');
const { createApp, SERVICE } = require('./app');
const { createAsistente, crearCliente } = require('./asistente/servicio');

const PORT = process.env.PORT || 3004;

// Asistente (Fase 7.6): sin ANTHROPIC_API_KEY responde "no disponible" en
// lugar de fallar; el filtro de emergencias y consultas médicas funciona igual
const anthropic = crearCliente();
if (!anthropic) console.warn(`[${SERVICE}] ANTHROPIC_API_KEY no configurada: el asistente responde "no disponible"`);
const asistente = createAsistente({ anthropic, redis: new Redis(process.env.REDIS_URL) });

createApp({ asistente }).listen(PORT, () => console.log(`[${SERVICE}] escuchando en :${PORT}`));
