// Detalle de un aviso recibido por push (toma sin confirmar, posible caída,
// recordatorio de cita). Muestra el mensaje tal como llegó: la app no
// interpreta clínicamente (regla 7.1).
import { Link, Stack, useLocalSearchParams } from 'expo-router';
import { useAuth } from '../auth/AuthContext';
import { Boton, Mensaje, Pantalla, Parrafo, Titulo } from '../ui/components';

export default function Alerta() {
  const { titulo, cuerpo, condicion, adulto_id: adultoId } = useLocalSearchParams();
  const { user } = useAuth();
  const esCaida = condicion === 'caida_detectada';
  const esCuidador = user?.rol === 'cuidador';

  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Aviso' }} />
      <Titulo>{titulo || 'Aviso'}</Titulo>
      <Mensaje tipo={esCaida ? 'error' : 'aviso'}>{cuerpo}</Mensaje>
      {esCaida ? (
        <Parrafo>Comunicate con la persona. Si no responde, llamá a emergencias.</Parrafo>
      ) : null}
      {esCuidador && adultoId ? (
        <Link href={{ pathname: '/persona/[id]', params: { id: adultoId } }} asChild>
          <Boton titulo="Ver su día" variante="secundario" />
        </Link>
      ) : null}
      <Link href="/" asChild>
        <Boton titulo="Volver al inicio" />
      </Link>
    </Pantalla>
  );
}
