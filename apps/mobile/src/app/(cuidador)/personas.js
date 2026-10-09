// Provisoria (etapa 3.1): se completa en la etapa 3.5
import { Stack } from 'expo-router';
import { useAuth } from '../../auth/AuthContext';
import { Boton, Pantalla, Parrafo, Titulo } from '../../ui/components';

export default function Personas() {
  const { user, signOut } = useAuth();
  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Mis personas' }} />
      <Titulo>Hola, {user.nombre_completo}</Titulo>
      <Parrafo>Acá vas a ver a las personas que acompañás y sus alertas.</Parrafo>
      <Boton titulo="Salir" variante="secundario" onPress={signOut} />
    </Pantalla>
  );
}
