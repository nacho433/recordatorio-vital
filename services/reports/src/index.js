const { createApp, SERVICE } = require('./app');
const { createRemindersClient } = require('./services/remindersClient');

const PORT = process.env.PORT || 3005;

const remindersClient = createRemindersClient({
  baseUrl: process.env.REMINDERS_URL || 'http://reminders:3002',
  internalToken: process.env.INTERNAL_TOKEN,
});

createApp({ remindersClient }).listen(PORT, () => console.log(`[${SERVICE}] escuchando en :${PORT}`));
