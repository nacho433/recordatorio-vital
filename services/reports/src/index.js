const express = require('express');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3005;
const SERVICE = 'reports';

app.get('/health', (req, res) => res.json({ service: SERVICE, status: 'ok' }));

// TODO: rutas del servicio "reports"

app.listen(PORT, () => console.log(`[${SERVICE}] escuchando en :${PORT}`));
