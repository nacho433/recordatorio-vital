// Pantalla "Mi presión" (Fase 6R.1b): carga manual desde un tensiómetro.
// Independiente de plataforma (regla 7.7): funciona en Android e iOS, con o
// sin red (el motor la encola y la sube en el sync).
import { useEffect } from 'react';
import { router, Stack } from 'expo-router';
import { motor } from '../../sync';
import { estudio } from '../../estudio';
import { FormularioPresion } from '../../salud/FormularioPresion';
import { Pantalla } from '../../ui/components';

export default function Presion() {
  const volver = () => (router.canGoBack() ? router.back() : router.replace('/hoy'));

  // Instrumentación del piloto (6R.1, docs/instrumento-piloto.md): empieza al
  // abrir la pantalla y termina al aceptar la confirmación y guardar; éxito si
  // se guardó sin usar "Corregir". Salir sin guardar es un fracaso (como en
  // cargar_remedio): si ya se guardó, la tarea terminó y esto no hace nada.
  useEffect(() => {
    estudio.iniciarTarea('cargar_presion');
    return () => { estudio.terminarTarea('cargar_presion', 0); };
  }, []);

  async function guardar(form, { corrigio }) {
    const r = await motor.cargarPresion(form);
    if (r.encolada) await estudio.terminarTarea('cargar_presion', corrigio ? 0 : 1);
    return r;
  }

  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Mi presión' }} />
      <FormularioPresion onGuardar={guardar} onVolver={volver} />
    </Pantalla>
  );
}
