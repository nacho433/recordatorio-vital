// Pantallas del adulto mayor: solo accesibles con ese rol
import { Redirect, Stack } from 'expo-router';
import { useAuth } from '../../auth/AuthContext';
import { font } from '../../ui/theme';

export default function AdultoLayout() {
  const { status, user } = useAuth();
  if (status !== 'signedIn') return <Redirect href="/" />;
  if (user.rol !== 'adulto_mayor') return <Redirect href="/" />;
  return <Stack screenOptions={{ headerTitleStyle: { fontSize: font.grande } }} />;
}
