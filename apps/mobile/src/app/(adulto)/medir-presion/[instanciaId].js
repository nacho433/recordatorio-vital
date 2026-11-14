// Pantalla de la guía de preparación (Fase 6R.6b): se abre al tocar la alarma
// del control de presión o "Cómo prepararme" en "Hoy". Medir con el tensiómetro
// de brazo o con el reloj cumple el control solo (canal automatico) en cuanto
// llega la lectura; "Me medí con otro equipo" lo marca sin registro (toque).
import { useEffect, useState } from 'react';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { motor } from '../../../sync';
import { tts } from '../../../voz/adaptadores';
import { GuiaPresion } from '../../../salud/GuiaPresion';
import { Pantalla } from '../../../ui/components';

// Estados de Samsung Health en los que el reloj no es una opción
const SIN_RELOJ = ['no_disponible', 'sin_sdk', 'no_instalado'];

export default function PantallaGuiaPresion() {
  const { instanciaId } = useLocalSearchParams();
  const [relojDisponible, setRelojDisponible] = useState(false);

  useEffect(() => {
    motor.estadoSamsung().then((e) => setRelojDisponible(!SIN_RELOJ.includes(e))).catch(() => {});
  }, []);

  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Tomarte la presión' }} />
      <GuiaPresion
        relojDisponible={relojDisponible}
        onTensiometro={() => router.push('/presion')}
        onReloj={() => router.push('/presion-reloj')}
        onOtroEquipo={() => motor.marcarMedidoSinRegistro(instanciaId)}
        hablar={(texto) => tts.hablar(texto)}
        detener={() => tts.detener()}
      />
    </Pantalla>
  );
}
