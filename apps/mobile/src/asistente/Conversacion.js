// Conversación con el asistente (Fase 7.6). Texto, con la opción de escuchar
// la respuesta (texto a voz de la Fase 5). Necesita internet: sin red lo dice y
// ofrece llamar al acompañante, que no necesita datos.
//
// La conversación vive solo en la pantalla: no se guarda en el teléfono ni en
// el servidor (retención mínima). Al servidor van las últimas 6 vueltas.
//
// Todo lo externo llega por props, así se prueba sin teléfono ni red.
import { useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Boton, Campo, Mensaje, Opciones, Parrafo } from '../ui/components';
import { useEstilos, useTema } from '../ui/tema';

export const MAX_VUELTAS = 6;
export const MAX_CARACTERES = 500;
const BIENVENIDA = '¡Hola! Puedo contarte qué remedios tenés hoy y ayudarte con la app. Para dudas de salud, lo mejor es tu médico.';

// Lo que se lee en voz alta: sin viñetas ("- ", "• ", "1. "), asteriscos ni
// numerales de formato, que la voz lee como "menos", "asterisco"...
export function textoParaVoz(texto) {
  return String(texto ?? '')
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-–—•*+]|\d{1,2}[.)])\s+/, '').trim())
    .filter(Boolean)
    .map((l) => (/[.!?:;,]$/.test(l) ? l : `${l}.`))
    .join(' ')
    .replace(/[*_#`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function Conversacion({ enviar, contexto, hablar, detener, acompanantes, llamar }) {
  const styles = useEstilos(crearEstilos);
  const { colors } = useTema();
  const [mensajes, setMensajes] = useState([]);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [sinRed, setSinRed] = useState(false);
  const [error, setError] = useState(null);
  const [enVoz, setEnVoz] = useState('no');
  const [lista, setLista] = useState([]);
  const ocupado = useRef(false);

  async function mandar() {
    const pregunta = texto.trim().slice(0, MAX_CARACTERES);
    if (!pregunta || ocupado.current) return;
    ocupado.current = true;
    const historial = [...mensajes, { rol: 'persona', texto: pregunta }];
    setMensajes(historial);
    setTexto('');
    setEnviando(true);
    setError(null);
    detener?.();
    try {
      const datos = await contexto();
      const { respuesta } = await enviar({ ...datos, mensajes: historial.slice(-MAX_VUELTAS) });
      setSinRed(false);
      setMensajes([...historial, { rol: 'asistente', texto: respuesta }]);
      if (enVoz === 'si') hablar(textoParaVoz(respuesta));
    } catch (err) {
      if (err?.isNetwork) {
        setSinRed(true);
        setLista(await acompanantes().catch(() => []));
      } else {
        setError('No pude responder ahora. Probá de nuevo en un rato.');
      }
    } finally {
      ocupado.current = false;
      setEnviando(false);
    }
  }

  return (
    <View style={styles.contenedor}>
      <Parrafo suave>{BIENVENIDA}</Parrafo>
      {mensajes.map((m, i) => (
        <View
          key={i}
          accessibilityLiveRegion={m.rol === 'asistente' ? 'polite' : 'none'}
          style={[styles.burbuja, m.rol === 'persona' ? styles.persona : styles.asistente]}
        >
          <Text style={styles.autor}>{m.rol === 'persona' ? 'Vos' : 'Asistente'}</Text>
          <Text style={styles.texto}>{m.texto}</Text>
        </View>
      ))}
      {enviando ? <ActivityIndicator size="large" color={colors.primario} accessibilityLabel="El asistente está respondiendo" /> : null}

      {sinRed ? (
        <View style={styles.sinRed}>
          <Mensaje tipo="aviso">No hay conexión: el asistente necesita internet. Si necesitás algo, llamá a tu acompañante.</Mensaje>
          {lista.map((a) => (
            <Boton key={a.telefono} titulo={`Llamar a ${a.nombre}`} variante="secundario" onPress={() => llamar(a.telefono)} />
          ))}
        </View>
      ) : null}
      <Mensaje>{error}</Mensaje>

      <Campo
        etiqueta="Tu mensaje"
        value={texto}
        onChangeText={setTexto}
        maxLength={MAX_CARACTERES}
        multiline
        placeholder="Escribí tu pregunta"
      />
      <Boton titulo="Enviar" onPress={mandar} deshabilitado={!texto.trim() || enviando} />
      <Opciones
        etiqueta="Leer las respuestas en voz alta"
        valor={enVoz}
        onChange={setEnVoz}
        opciones={[{ valor: 'si', etiqueta: 'Sí' }, { valor: 'no', etiqueta: 'No' }]}
      />
    </View>
  );
}

const crearEstilos = ({ colors, font, interlineado, espacio }) => StyleSheet.create({
  contenedor: { gap: espacio - 2 },
  burbuja: { padding: 14, borderRadius: 12, gap: 4 },
  persona: { backgroundColor: colors.tarjeta, alignSelf: 'flex-end', maxWidth: '90%' },
  asistente: { backgroundColor: colors.exitoFondo, alignSelf: 'flex-start', maxWidth: '90%' },
  autor: { fontSize: font.chico, fontWeight: '700', color: colors.textoSuave },
  texto: { fontSize: font.normal, color: colors.texto, lineHeight: interlineado },
  sinRed: { gap: 10 },
});
