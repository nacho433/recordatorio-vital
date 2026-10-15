// Configuración del gateway desde variables de entorno
const { parseOrigenes } = require('./middleware/cors');

function loadConfig(env = process.env) {
  return {
    redisUrl: env.REDIS_URL,
    internalToken: env.INTERNAL_TOKEN,
    corsOrigins: parseOrigenes(env.CORS_ORIGIN),
    targets: {
      auth: env.AUTH_URL || 'http://auth:3001',
      reminders: env.REMINDERS_URL || 'http://reminders:3002',
      notifications: env.NOTIFICATIONS_URL || 'http://notifications:3003',
      reports: env.REPORTS_URL || 'http://reports:3005',
      voice: env.VOICE_URL || 'http://voice:3004',
      health: env.HEALTH_URL || 'http://health:8000',
    },
    accessCacheTtlS: Number(env.ACCESS_CACHE_TTL_S || 30),
    loginRateLimit: {
      max: Number(env.LOGIN_RATE_LIMIT_MAX || 10),
      windowS: Number(env.LOGIN_RATE_LIMIT_WINDOW_S || 60),
    },
  };
}

module.exports = { loadConfig };
