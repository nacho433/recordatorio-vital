const express = require('express');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3001;
const SERVICE = 'auth';

app.get('/health', (req, res) => res.json({ service: SERVICE, status: 'ok' }));

// TODO: rutas del servicio "auth"

app.listen(PORT, () => console.log(`[${SERVICE}] escuchando en :${PORT}`));
