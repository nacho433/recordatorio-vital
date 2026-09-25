const express = require('express');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3003;
const SERVICE = 'notifications';

app.get('/health', (req, res) => res.json({ service: SERVICE, status: 'ok' }));

// TODO: rutas del servicio "notifications"

app.listen(PORT, () => console.log(`[${SERVICE}] escuchando en :${PORT}`));
