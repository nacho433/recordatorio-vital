const express = require('express');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3004;
const SERVICE = 'voice';

app.get('/health', (req, res) => res.json({ service: SERVICE, status: 'ok' }));

// TODO: rutas del servicio "voice"

app.listen(PORT, () => console.log(`[${SERVICE}] escuchando en :${PORT}`));
