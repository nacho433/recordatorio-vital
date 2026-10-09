// Pantallas del cuidador: solo accesibles con ese rol
import { Redirect, Stack } from 'expo-router';
import { useAuth } from '../../auth/AuthContext';
import { font } from '../../ui/theme';

export default function CuidadorLayout() {
  const { status, user } = useAuth();
  if (status !== 'signedIn') return <Redirect href="/" />;
  if (user.rol !== 'cuidador') return <Redirect href="/" />;
  return <Stack screenOptions={{ headerTitleStyle: { fontSize: font.grande } }} />;
}
