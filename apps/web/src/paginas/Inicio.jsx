// Provisoria (etapa 4.1): el dashboard de personas llega en la etapa 4.2
import { useAuth } from '@rv/client/react';

export function Inicio() {
  const { user } = useAuth();
  return (
    <>
      <h1>Hola, {user.nombre_completo.split(' ')[0]}</h1>
      <p>Acá vas a ver a las personas que acompañás y cómo viene su día.</p>
    </>
  );
}
