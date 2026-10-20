// Pantallas del cuidador: solo accesibles con ese rol
import { Redirect, Stack } from 'expo-router';
import { useAuth } from '@rv/client/react';
import { useTema } from '../../ui/tema';

export default function CuidadorLayout() {
  const { status, user } = useAuth();
  const { font } = useTema();
  if (status !== 'signedIn') return <Redirect href="/" />;
  if (user.rol !== 'cuidador') return <Redirect href="/" />;
  return <Stack screenOptions={{ headerTitleStyle: { fontSize: font.grande } }} />;
}
