const { Redis } = require('ioredis');
const { createApp, SERVICE } = require('./app');
const { loadConfig } = require('./config');

const PORT = process.env.PORT || 3000;
const config = loadConfig();
const redis = new Redis(config.redisUrl);

createApp({ redis, config }).listen(PORT, () => console.log(`[${SERVICE}] escuchando en :${PORT}`));
