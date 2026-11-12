// Pantalla "Presión con el reloj" (Fase 6R.5b): separada de "Mi presión" a
// propósito. "Mi presión" es la tarea instrumentada cargar_presion del piloto
// (solo carga manual, docs/instrumento-piloto.md §7); si esta pantalla viviera
// ahí, medir con el reloj contaría como un abandono de la carga manual.
import { useCallback, useEffect, useState } from 'react';
import { router, Stack } from 'expo-router';
import { motor } from '../../sync';
import { PresionReloj } from '../../salud/PresionReloj';
import { Pantalla } from '../../ui/components';

// Una medición cuenta como "de ahora" si se tomó hasta 15 minutos antes de abrir
// la pantalla (la persona puede medirse primero y abrir la app después)
const MARGEN_MS = 15 * 60 * 1000;

export default function PantallaPresionReloj() {
  const [estado, setEstado] = useState(null);
  const [desde] = useState(() => new Date(Date.now() - MARGEN_MS).toISOString());
  const volver = () => (router.canGoBack() ? router.back() : router.replace('/hoy'));

  const revisar = useCallback(async () => setEstado(await motor.estadoSamsung()), []);
  useEffect(() => { revisar(); }, [revisar]);

  async function conectar() {
    const r = await motor.conectarSamsung();
    await revisar();
    return r;
  }

  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Presión con el reloj' }} />
      <PresionReloj
        estado={estado}
        onConectar={conectar}
        onBuscar={() => motor.buscarPresionDelReloj({ desde })}
        onCargarAMano={() => router.push('/presion')}
        onVolver={volver}
      />
    </Pantalla>
  );
}
