// Antes que nada: conecta la sesión con la capa offline y define las tareas de fondo
import '../arranque';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider } from '../auth/AuthContext';
import { auth } from '../services';
import { font } from '../ui/theme';

export default function RootLayout() {
  return (
    <AuthProvider controller={auth}>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerTitleStyle: { fontSize: font.grande } }} />
    </AuthProvider>
  );
}
