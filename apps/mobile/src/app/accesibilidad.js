// Pantalla "Tamaño y contraste" (Fase 8.1), para cualquier rol: cada persona
// elige su nivel. Se aplica al instante, también sin red, y se sincroniza con
// auth cuando hay conexión. Si el acompañante lo cambió desde el panel (8.3),
// la persona siempre puede volver a elegir acá: decide ella.
import { useEffect, useState } from 'react';
import { router, Stack } from 'expo-router';
import { motor } from '../sync';
import { SelectorDeNivel } from '../accesibilidad/SelectorDeNivel';
import { Boton, Pantalla, Parrafo, Titulo } from '../ui/components';

export default function Accesibilidad() {
  const [nivel, setNivel] = useState(null);

  useEffect(() => {
    const cargar = () => motor.perfilAccesibilidad().then((p) => setNivel(p.nivel)).catch(() => {});
    cargar();
    return motor.suscribir(cargar);
  }, []);

  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Tamaño y contraste' }} />
      <Titulo>Tamaño y contraste</Titulo>
      <Parrafo>Elegí cómo querés ver la app. Solo cambia el tamaño de la letra, el contraste y el espacio entre botones: todo queda en el mismo lugar.</Parrafo>
      <Parrafo suave>Siempre decidís vos: si tu acompañante lo cambió desde el panel, podés volver a elegir acá cuando quieras.</Parrafo>
      {nivel ? <SelectorDeNivel nivel={nivel} onElegir={(n) => motor.elegirNivel(n, { ajusteManual: true })} /> : null}
      {/* Para quien supervisa el piloto (8.2b); pide el código del piloto */}
      <Boton titulo="Sesión de estudio (supervisada)" variante="secundario" onPress={() => router.push('/estudio')} />
    </Pantalla>
  );
}
