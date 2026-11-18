// Explicación inicial del botón de ayuda, una sola vez. Es el ÚNICO lugar donde
// se pide el permiso de ubicación: nunca en el momento de la emergencia.
import { StyleSheet, View } from 'react-native';
import { Boton, Parrafo } from '../ui/components';
import { useEstilos } from '../ui/tema';
import { TEXTO_EMERGENCIA } from '../ubicacion/textos';

export function ExplicacionAyuda({ pedirPermiso, onListo }) {
  const styles = useEstilos(crearEstilos);
  async function conUbicacion() {
    await pedirPermiso().catch(() => false); // sin permiso, igual funciona sin ubicación
    onListo();
  }

  return (
    <View style={styles.tarjeta}>
      <Parrafo>
        Si te caés o necesitás ayuda, tocá «Necesito ayuda». Te vamos a pedir que confirmes y avisamos a tus acompañantes.
      </Parrafo>
      <Parrafo>¿Querés que el aviso incluya dónde estás?</Parrafo>
      {/* Fase 6U.4b (U9): la excepción de emergencia, antes de elegir */}
      <Parrafo suave>{TEXTO_EMERGENCIA}</Parrafo>
      <Boton titulo="Sí, incluir dónde estoy" onPress={conUbicacion} />
      <Boton titulo="No, sin ubicación" variante="secundario" onPress={onListo} />
    </View>
  );
}

const crearEstilos = ({ colors }) => StyleSheet.create({
  tarjeta: { gap: 12, padding: 16, borderRadius: 12, backgroundColor: colors.tarjeta },
});
