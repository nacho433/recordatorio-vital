// Pantalla del asistente conversacional (Fase 7.6). El código es multiplataforma
// (no depende del reloj ni de Health Connect); se valida en Android por
// coherencia con el piloto.
//
// Contexto mínimo que viaja al servidor: el nombre de pila y las tomas de hoy,
// tomadas de la copia local del teléfono. Nunca datos de salud.
import { useCallback } from 'react';
import { Stack } from 'expo-router';
import { rangoDelDia } from '@rv/client';
import { useAuth } from '@rv/client/react';
import { endpoints } from '../../services';
import { motor } from '../../sync';
import { tts } from '../../voz/adaptadores';
import { Conversacion } from '../../asistente/Conversacion';
import { tomasDeHoy } from '../../asistente/contexto';
import { Pantalla } from '../../ui/components';
import { llamar } from './ayuda';

export default function Asistente() {
  const { user } = useAuth();
  const contexto = useCallback(async () => {
    const { desde, hasta } = rangoDelDia();
    return {
      nombre: user.nombre_completo.split(' ')[0],
      tomas_hoy: tomasDeHoy(await motor.filasDelRango(user.id, desde, hasta)),
    };
  }, [user]);

  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Asistente' }} />
      <Conversacion
        enviar={(datos) => endpoints.asistente(datos)}
        contexto={contexto}
        hablar={(t) => tts.hablar(t)}
        detener={() => tts.detener()}
        acompanantes={() => motor.acompanantes()}
        llamar={llamar}
      />
    </Pantalla>
  );
}
