// Provisoria (etapa 4.0): verifica la conexión con el gateway.
// Se reemplaza por el login y el panel en la etapa 4.1.
import { useEffect, useState } from 'react';
import { API_URL } from './config';

export async function verificarGateway(fetchImpl = fetch) {
  try {
    const res = await fetchImpl(`${API_URL}/health`);
    const body = await res.json();
    return body.status === 'ok' ? `Conectado (${body.service})` : 'El servidor no respondió bien';
  } catch {
    return `No se pudo conectar con ${API_URL}`;
  }
}

export function App() {
  const [estado, setEstado] = useState('Verificando…');
  useEffect(() => { verificarGateway().then(setEstado); }, []);
  return (
    <main className="contenedor">
      <h1>Recordatorio Vital — Panel del cuidador</h1>
      <p role="status">{estado}</p>
    </main>
  );
}
