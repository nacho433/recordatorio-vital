// Pantalla del asistente conversacional (Fase 7.6). El código es multiplataforma
// (no depende del reloj ni de Health Connect); se valida en Android por
// coherencia con el piloto.
//
// Contexto mínimo que viaja al servidor (ampliado el 2026-11-28): el nombre de
// pila, la fecha de hoy, las tomas de hoy y de mañana y las citas de los próximos
// 7 días, solo con título, fecha y hora. Nunca datos de salud.
import { useCallback } from 'react';
import { Stack } from 'expo-router';
import { useAuth } from '@rv/client/react';
import { endpoints } from '../../services';
import { motor } from '../../sync';
import { tts } from '../../voz/adaptadores';
import { Conversacion } from '../../asistente/Conversacion';
import { tomasDeHoy, citasProximas, rangosAsistente } from '../../asistente/contexto';
import { Pantalla } from '../../ui/components';
import { llamar } from './ayuda';

export default function Asistente() {
  const { user } = useAuth();
  const contexto = useCallback(async () => {
    const r = rangosAsistente();
    // Las tomas salen de la copia local (cubre 48 h); las citas de 7 días, del
    // servidor (el asistente ya necesita red). Si falla, falla la pregunta entera:
    // nunca se manda una lista de citas vacía que haga decir "no tenés turnos".
    const [hoy, manana, citas] = await Promise.all([
      motor.filasDelRango(user.id, r.hoyDesde, r.hoyHasta),
      motor.filasDelRango(user.id, r.mananaDesde, r.mananaHasta),
      endpoints.appointments(user.id, { from: r.citasDesde, to: r.citasHasta }),
    ]);
    return {
      nombre: user.nombre_completo.split(' ')[0],
      hoy: r.hoy,
      tomas_hoy: tomasDeHoy(hoy),
      tomas_manana: tomasDeHoy(manana),
      citas: citasProximas(citas),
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
