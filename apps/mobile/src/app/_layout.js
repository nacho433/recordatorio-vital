// Antes que nada: conecta la sesión con la capa offline y define las tareas de fondo
import '../arranque';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, useAuth } from '../auth/AuthContext';
import { usePush } from '../push/usePush';
import { auth } from '../services';
import { font } from '../ui/theme';

function Navegacion() {
  const { status } = useAuth();
  usePush(status === 'signedIn');
  return <Stack screenOptions={{ headerTitleStyle: { fontSize: font.grande } }} />;
}

export default function RootLayout() {
  return (
    <AuthProvider controller={auth}>
      <StatusBar style="dark" />
      <Navegacion />
    </AuthProvider>
  );
}
