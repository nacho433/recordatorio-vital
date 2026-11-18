// Guía de preparación para medirse la presión (Fase 6R.6b, decisiones B3 y B4).
//
// Fuente (verificada, docs/decision-fase6.md §13.8 y docs/fase-6r5-presion-reloj.md):
// - Consenso Argentino de Hipertensión Arterial 2025, FAC-SAHA-SAC (Rev Argent
//   Cardiol 2025; 93 Supl. 10, DOI 10.7775/rac.es.v93.s10): tensiómetro
//   oscilométrico validado DE BRAZO y la tabla de medición domiciliaria (vejiga
//   vacía antes de medir; "Tabla 3" en la edición de la FAC, que se leyó primero);
// - Guías de la Sociedad Argentina de Hipertensión (p. 17 y 19) y Libro SAHA,
//   cap. 83: 5 min de reposo; 30 min sin tabaco, infusiones ni ejercicio; sentado
//   con la espalda apoyada, piernas sin cruzar, pies en el piso; brazo descubierto
//   y apoyado a la altura del corazón; sin hablar ni mover el brazo.
//
// Regla 7.1: explica CÓMO medirse; no interpreta valores ni sugiere la frecuencia.
// B4: el descanso de 5 min se muestra y se puede saltear (no bloquea nada).
// C2: el reloj es una opción de primera, con su aviso de medición aproximada;
// el tensiómetro de brazo es la referencia, no un paso obligatorio previo.
// Presentación pura: las acciones llegan por props.
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { AVISO_RELOJ } from '@rv/client';
import { Boton, Mensaje, Parrafo, Titulo } from '../ui/components';

export const PASOS_PREPARACION = [
  'En los 30 minutos antes, no fumes, no tomes café, mate ni otras infusiones, y no hagas ejercicio.',
  'Si tenés ganas, andá al baño antes de medirte.',
  'Sentate con la espalda apoyada, las piernas sin cruzar y los dos pies en el piso.',
  'Apoyá el brazo sobre una mesa, a la altura del corazón, sin ropa que lo apriete.',
  'Antes de medir, descansá 5 minutos así, sin levantarte.',
  'Mientras mide, no hables ni muevas el brazo.',
];

export const FUENTE_GUIA = 'Pasos según el Consenso Argentino de Hipertensión Arterial 2025 (FAC, SAHA y SAC) y las guías de la Sociedad Argentina de Hipertensión Arterial. No reemplazan las indicaciones de tu médico.';

export const DESCANSO_S = 5 * 60;

const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function GuiaPresion({
  relojDisponible = false, onTensiometro, onReloj, onOtroEquipo, hablar, detener, ahora = () => Date.now(),
}) {
  // El descanso se cuenta por marcas de tiempo: sigue bien aunque la app pase a segundo plano
  const [inicio, setInicio] = useState(null);
  const [restante, setRestante] = useState(DESCANSO_S);
  const [salteado, setSalteado] = useState(false);
  const [hablando, setHablando] = useState(false);
  const [anotado, setAnotado] = useState(false);
  const montado = useRef(true);
  // La voz se detiene solo al salir de la pantalla (no en cada segundo del descanso)
  const detenerRef = useRef(detener);
  detenerRef.current = detener;
  useEffect(() => () => { montado.current = false; detenerRef.current?.(); }, []);

  const ahoraRef = useRef(ahora);
  ahoraRef.current = ahora;
  useEffect(() => {
    if (inicio == null) return undefined;
    const tic = () => setRestante(Math.max(0, DESCANSO_S - Math.floor((ahoraRef.current() - inicio) / 1000)));
    tic();
    const id = setInterval(tic, 1000);
    return () => clearInterval(id);
  }, [inicio]);

  const listo = salteado || (inicio != null && restante === 0);

  async function escuchar() {
    if (hablando) {
      detener?.();
      setHablando(false);
      return;
    }
    setHablando(true);
    await hablar?.(['Cómo prepararte para medir la presión.', ...PASOS_PREPARACION].join(' '));
    if (montado.current) setHablando(false);
  }

  async function otroEquipo() {
    await onOtroEquipo();
    setAnotado(true);
  }

  return (
    <View style={{ gap: 16 }}>
      <Titulo>Cómo prepararte para medir la presión</Titulo>
      {PASOS_PREPARACION.map((paso, i) => <Parrafo key={paso}>{`${i + 1}. ${paso}`}</Parrafo>)}
      <Boton titulo={hablando ? 'Dejar de escuchar' : 'Escuchar los pasos'} variante="secundario" onPress={escuchar} />

      <Titulo>Descanso de 5 minutos</Titulo>
      {listo ? (
        <Mensaje tipo="ok">Listo, ya podés medirte.</Mensaje>
      ) : inicio == null ? (
        <Boton titulo="Empezar los 5 minutos" onPress={() => setInicio(ahora())} />
      ) : (
        <Parrafo>{`Faltan ${mmss(restante)}`}</Parrafo>
      )}
      {!listo ? <Boton titulo="Saltear el descanso" variante="secundario" onPress={() => setSalteado(true)} /> : null}

      <Titulo>¿Con qué te medís?</Titulo>
      <Boton titulo="Con el tensiómetro de brazo" onPress={onTensiometro} />
      <Parrafo suave>Es la medición de referencia, la más precisa.</Parrafo>
      {relojDisponible ? (
        <>
          <Boton titulo="Con el reloj" onPress={onReloj} />
          <Parrafo suave>{AVISO_RELOJ}</Parrafo>
        </>
      ) : null}
      {anotado ? (
        <Mensaje tipo="ok">Listo, quedó anotado que te mediste.</Mensaje>
      ) : (
        <Boton titulo="Me medí con otro equipo" variante="secundario" onPress={otroEquipo} />
      )}

      <Parrafo suave>{FUENTE_GUIA}</Parrafo>
    </View>
  );
}
