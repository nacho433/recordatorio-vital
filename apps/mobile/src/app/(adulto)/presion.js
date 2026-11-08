// Pantalla "Mi presión" (Fase 6R.1b): carga manual desde un tensiómetro.
// Independiente de plataforma (regla 7.7): funciona en Android e iOS, con o
// sin red (el motor la encola y la sube en el sync).
import { router, Stack } from 'expo-router';
import { motor } from '../../sync';
import { FormularioPresion } from '../../salud/FormularioPresion';
import { Pantalla } from '../../ui/components';

export default function Presion() {
  const volver = () => (router.canGoBack() ? router.back() : router.replace('/hoy'));
  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Mi presión' }} />
      <FormularioPresion onGuardar={(form) => motor.cargarPresion(form)} onVolver={volver} />
    </Pantalla>
  );
}
