const { createApp, SERVICE } = require('./app');

const PORT = process.env.PORT || 3000;

createApp().listen(PORT, () => console.log(`[${SERVICE}] escuchando en :${PORT}`));
