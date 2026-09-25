const express = require('express');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const SERVICE = 'gateway';

app.get('/health', (req, res) => res.json({ service: SERVICE, status: 'ok' }));

// TODO: rutas del servicio "gateway"

app.listen(PORT, () => console.log(`[${SERVICE}] escuchando en :${PORT}`));
