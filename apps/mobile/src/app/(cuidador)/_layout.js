// Pantallas del cuidador: solo accesibles con ese rol
import { Redirect, Stack } from 'expo-router';
import { useAuth } from '@rv/client/react';
import { accesoAlGrupo } from '../../auth/navegacion';
import { useTema } from '../../ui/tema';

export default function CuidadorLayout() {
  const acceso = accesoAlGrupo(useAuth(), 'cuidador');
  const { font } = useTema();
  if (acceso === 'esperar') return null; // conserva el destino (p. ej. el detalle de un aviso)
  if (acceso === 'salir') return <Redirect href="/" />;
  return <Stack screenOptions={{ headerTitleStyle: { fontSize: font.grande } }} />;
}
