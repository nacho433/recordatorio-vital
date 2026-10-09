// Punto de entrada: decide a dónde ir según la sesión y el rol
import { ActivityIndicator, View } from 'react-native';
import { Redirect, Stack } from 'expo-router';
import { useAuth } from '../auth/AuthContext';
import { colors } from '../ui/theme';
import { destinoPara } from '../auth/navegacion';

export default function Inicio() {
  const state = useAuth();
  const destino = destinoPara(state);
  if (destino) return <Redirect href={destino} />;
  return (
    <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.fondo }}>
      <Stack.Screen options={{ headerShown: false }} />
      <ActivityIndicator size="large" color={colors.primario} accessibilityLabel="Cargando" />
    </View>
  );
}
