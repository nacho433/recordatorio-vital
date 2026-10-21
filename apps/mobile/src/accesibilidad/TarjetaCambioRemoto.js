// Aviso en "Hoy" cuando el nivel cambió desde afuera (Fase 8.3): el panel del
// acompañante u otro teléfono. La persona siempre puede volver al anterior con
// un toque; decide ella. Es una tarjeta, no un aviso emergente.
import { StyleSheet, View } from 'react-native';
import { NIVELES } from '@rv/client';
import { Boton, Parrafo } from '../ui/components';
import { useEstilos } from '../ui/tema';

export function TarjetaCambioRemoto({ perfil, onVolver, onAceptar }) {
  const styles = useEstilos(crearEstilos);
  if (!perfil?.cambio_remoto) return null;
  const actual = NIVELES[perfil.nivel];
  const anterior = NIVELES[perfil.cambio_remoto.anterior];
  if (!actual || !anterior) return null;
  return (
    <View style={styles.tarjeta} accessibilityLabel="Cambio de tamaño y contraste">
      <Parrafo>Se cambió el tamaño y contraste a «{actual.nombre}», desde el panel de tu acompañante o desde otro teléfono.</Parrafo>
      <Parrafo suave>Si no te gusta, podés volver a «{anterior.nombre}». Siempre decidís vos, también después en «Tamaño y contraste».</Parrafo>
      <Boton titulo={`Volver a ${anterior.nombre}`} onPress={onVolver} />
      <Boton titulo="Así está bien" variante="secundario" onPress={onAceptar} />
    </View>
  );
}

const crearEstilos = ({ colors, espacio, bordeAncho }) => StyleSheet.create({
  tarjeta: {
    gap: espacio / 2, padding: 16, borderRadius: 14, backgroundColor: colors.primarioFondo,
    borderWidth: bordeAncho - 1, borderColor: colors.primario,
  },
});
