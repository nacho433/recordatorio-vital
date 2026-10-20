// Pantallas del adulto mayor: solo accesibles con ese rol
import { Redirect, Stack } from 'expo-router';
import { useAuth } from '@rv/client/react';
import { useTema } from '../../ui/tema';
import { useSincronizacion } from '../../sync/useSincronizacion';

export default function AdultoLayout() {
  const { status, user } = useAuth();
  if (status !== 'signedIn' || user.rol !== 'adulto_mayor') return <Redirect href="/" />;
  return <ConSincronizacion />;
}

// Mientras el adulto mayor está en la app: sincronizar al abrir, al volver a
// primer plano y al recuperar la conexión
function ConSincronizacion() {
  useSincronizacion();
  const { font } = useTema();
  return <Stack screenOptions={{ headerTitleStyle: { fontSize: font.grande } }} />;
}
