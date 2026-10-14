// CORS con lista de orígenes permitidos (CORS_ORIGIN, separados por coma).
// En desarrollo no hace falta: el panel llama a través del proxy de Vite.
// En producción el panel (Firebase Hosting) y el gateway (Cloud Run) están en
// orígenes distintos. Un origen fuera de la lista no recibe encabezados CORS y
// el navegador bloquea la respuesta.
function cors(origenes = []) {
  const permitidos = new Set(origenes);
  return (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && permitidos.has(origin)) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Vary', 'Origin');
      res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.set('Access-Control-Max-Age', '600');
      if (req.method === 'OPTIONS') return res.status(204).end();
    }
    next();
  };
}

const parseOrigenes = (valor) => (valor || '').split(',').map((s) => s.trim()).filter(Boolean);

module.exports = { cors, parseOrigenes };
