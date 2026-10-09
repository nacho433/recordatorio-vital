const { createApp, SERVICE } = require('./app');

const PORT = process.env.PORT || 3005;

createApp().listen(PORT, () => console.log(`[${SERVICE}] escuchando en :${PORT}`));
