// Pantallas del adulto mayor: solo accesibles con ese rol
import { Redirect, Stack } from 'expo-router';
import { useAuth } from '@rv/client/react';
import { accesoAlGrupo } from '../../auth/navegacion';
import { useTema } from '../../ui/tema';
import { useSincronizacion } from '../../sync/useSincronizacion';

export default function AdultoLayout() {
  const acceso = accesoAlGrupo(useAuth(), 'adulto_mayor');
  if (acceso === 'esperar') return null; // conserva el destino (p. ej. la guía desde la alarma)
  if (acceso === 'salir') return <Redirect href="/" />;
  return <ConSincronizacion />;
}

// Mientras el adulto mayor está en la app: sincronizar al abrir, al volver a
// primer plano y al recuperar la conexión
function ConSincronizacion() {
  useSincronizacion();
  const { font } = useTema();
  return <Stack screenOptions={{ headerTitleStyle: { fontSize: font.grande } }} />;
}
