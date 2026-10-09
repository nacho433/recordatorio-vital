// Provisoria (etapa 3.1): se reemplaza por la lista del día en la etapa 3.2
import { Stack } from 'expo-router';
import { useAuth } from '../../auth/AuthContext';
import { Boton, Pantalla, Parrafo, Titulo } from '../../ui/components';

export default function Hoy() {
  const { user, signOut } = useAuth();
  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Hoy' }} />
      <Titulo>Hola, {user.nombre_completo}</Titulo>
      <Parrafo>Acá vas a ver tus remedios y citas del día.</Parrafo>
      <Boton titulo="Salir" variante="secundario" onPress={signOut} />
    </Pantalla>
  );
}
