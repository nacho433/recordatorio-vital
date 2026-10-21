// Sugerencia del motor de accesibilidad en "Hoy" (Fase 8.2a). Es una tarjeta,
// no un aviso emergente: nunca interrumpe una alarma ni el botón de ayuda.
// Explica el motivo en lenguaje simple y la persona decide.
import { StyleSheet, View } from 'react-native';
import { NIVELES } from '@rv/client';
import { Boton, Parrafo } from '../ui/components';
import { useEstilos } from '../ui/tema';

export function TarjetaSugerencia({ sugerencia, onResponder }) {
  const styles = useEstilos(crearEstilos);
  if (!sugerencia) return null;
  const nivel = NIVELES[sugerencia.nivelSugerido];
  return (
    <View style={styles.tarjeta} accessibilityLabel="Sugerencia de tamaño y contraste">
      <Parrafo>{sugerencia.motivo} {sugerencia.pregunta}</Parrafo>
      <Parrafo suave>{nivel.descripcion} Podés cambiarlo cuando quieras en «Tamaño y contraste».</Parrafo>
      <Boton titulo="Sí, más grande" onPress={() => onResponder(true)} />
      <Boton titulo="No, así está bien" variante="secundario" onPress={() => onResponder(false)} />
    </View>
  );
}

const crearEstilos = ({ colors, espacio, bordeAncho }) => StyleSheet.create({
  tarjeta: {
    gap: espacio / 2, padding: 16, borderRadius: 14, backgroundColor: colors.primarioFondo,
    borderWidth: bordeAncho - 1, borderColor: colors.primario,
  },
});
