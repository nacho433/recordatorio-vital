// Confirmación por voz de una toma. La app pregunta en voz alta, escucha la
// respuesta (en el teléfono, sin enviar audio) y confirma con canal 'voz'.
// Los botones están SIEMPRE visibles: la voz es una ayuda, no la única forma.
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { motor } from '../../../sync';
import { crearConversacionReal } from '../../../voz';
import { stt } from '../../../voz/adaptadores';
import { Boton, Mensaje, Pantalla, Titulo } from '../../../ui/components';
import { useEstilos } from '../../../ui/tema';
import { estudio } from '../../../estudio';

const TEXTO_FASE = {
  preparando: 'Preparando…',
  hablando: null, // se muestra lo que la app está diciendo
  escuchando: '🎤 Te escucho… respondé "sí" o "no".',
  interpretando: 'Un momento…',
  confirmado: 'Listo, quedó registrado.',
  negado: 'De acuerdo. Cuando la tomes, avisá.',
  alternativa: 'No te entendí. Podés usar los botones.',
};

export default function ConfirmarPorVoz() {
  const styles = useEstilos(crearEstilos);
  const { instanciaId } = useLocalSearchParams();
  const [fila, setFila] = useState(null);
  const [estado, setEstado] = useState({ fase: 'inicial' });
  const [descargando, setDescargando] = useState(false);
  const conversacion = useMemo(() => crearConversacionReal(), []);

  // Instrumentación del piloto (8.2b): responder por voz, de abrir a que se
  // entienda la respuesta (confirmó o negó). Si cae en los botones o se sale, no.
  useEffect(() => {
    estudio.iniciarTarea('responder_voz');
    return () => { estudio.terminarTarea('responder_voz', 0); };
  }, []);
  useEffect(() => {
    if (['confirmado', 'negado'].includes(estado.fase)) estudio.terminarTarea('responder_voz', 1);
    else if (['alternativa', 'no_disponible'].includes(estado.fase)) estudio.terminarTarea('responder_voz', 0);
  }, [estado.fase]);

  useEffect(() => {
    let activa = true;
    const baja = conversacion.suscribir((e) => { if (activa) setEstado(e); });
    motor.obtenerFila(instanciaId).then((f) => {
      if (!activa) return;
      setFila(f);
      if (f && ['pendiente', 'notificado', 'omitido'].includes(f.estado)) conversacion.iniciar(f);
    });
    // Al salir de la pantalla se cortan la voz y el micrófono
    return () => {
      activa = false;
      baja();
      conversacion.cancelar();
    };
  }, [instanciaId, conversacion]);

  async function confirmarConToque() {
    conversacion.cancelar();
    await motor.confirmar(instanciaId, 'toque');
    router.back();
  }

  async function descargarIdioma() {
    setDescargando(true);
    try {
      await stt.descargarIdioma(estado.idioma);
    } finally {
      setDescargando(false);
    }
  }

  if (fila === null) return <Pantalla><Titulo>Cargando…</Titulo></Pantalla>;
  if (!fila) {
    return (
      <Pantalla>
        <Titulo>No encontramos ese recordatorio</Titulo>
        <Boton titulo="Volver" onPress={() => router.back()} />
      </Pantalla>
    );
  }

  const terminado = ['confirmado', 'negado'].includes(estado.fase) || fila.estado === 'confirmado';
  const textoFase = estado.fase === 'hablando' ? estado.mensaje : TEXTO_FASE[estado.fase];

  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Responder con la voz' }} />
      <Titulo>{fila.titulo}</Titulo>

      <View
        accessibilityLiveRegion="polite"
        style={[styles.estado, estado.fase === 'escuchando' && styles.escuchando, estado.fase === 'confirmado' && styles.ok]}
      >
        <Text style={styles.textoEstado}>{textoFase ?? ' '}</Text>
        {estado.frase && ['interpretando', 'confirmado', 'negado'].includes(estado.fase) ? (
          <Text style={styles.frase}>Entendí: «{estado.frase}»</Text>
        ) : null}
      </View>

      {estado.fase === 'no_disponible' ? <Mensaje tipo="aviso">{estado.mensaje}</Mensaje> : null}
      {estado.fase === 'no_disponible' && estado.motivo === 'idioma_no_descargado' ? (
        <Boton titulo="Descargar el español" onPress={descargarIdioma} cargando={descargando} variante="secundario" />
      ) : null}

      {!terminado ? (
        <>
          <Boton titulo="Ya la tomé" variante="exito" etiqueta={`Confirmar que tomé ${fila.titulo}`} onPress={confirmarConToque} />
          <Boton titulo="Todavía no" variante="secundario" onPress={() => router.back()} />
          {['alternativa', 'no_disponible'].includes(estado.fase) && estado.motivo !== 'version' ? (
            <Boton titulo="Volver a intentar con la voz" variante="secundario" onPress={() => conversacion.iniciar(fila)} />
          ) : null}
        </>
      ) : (
        <Boton titulo="Volver" onPress={() => router.back()} />
      )}
    </Pantalla>
  );
}

const crearEstilos = ({ colors, font, bordeAncho }) => StyleSheet.create({
  estado: { minHeight: 120, borderRadius: 14, padding: 20, backgroundColor: colors.tarjeta, justifyContent: 'center', gap: 8 },
  escuchando: { backgroundColor: colors.primarioFondo, borderWidth: bordeAncho + 1, borderColor: colors.primario },
  ok: { backgroundColor: colors.exitoFondo },
  textoEstado: { fontSize: font.grande, color: colors.texto, fontWeight: '600' },
  frase: { fontSize: font.normal, color: colors.textoSuave },
});
