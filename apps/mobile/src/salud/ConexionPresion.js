// Tarjeta para conectar la presión del reloj (Health Connect), en "Hoy".
// Explica el permiso en lenguaje simple antes de pedirlo, guía a instalar
// Health Connect si falta y deja posponerlo. Con la conexión lista no ocupa
// lugar: solo una línea de estado. La app no muestra ni interpreta valores
// (regla 7.1); los ve el acompañante en el panel, con la leyenda.
import { useCallback, useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { Boton, Parrafo } from '../ui/components';
import { useEstilos } from '../ui/tema';
import { DISPONIBILIDAD } from './healthConnect';

export const LEYENDA = 'Es una estimación del reloj: no reemplaza un tensiómetro ni la consulta médica.';

export function ConexionPresion({ fuente, pospuesta, onPosponer, onConectada }) {
  const styles = useEstilos(crearEstilos);
  const [estado, setEstado] = useState(null);
  const [mostrar, setMostrar] = useState(false); // "Conectar" después de haber pospuesto

  const revisar = useCallback(async () => {
    setEstado(fuente ? await fuente.disponibilidad() : DISPONIBILIDAD.NO_SOPORTADO);
  }, [fuente]);

  // Se revisa al montar y al volver a la app (por ejemplo, desde la tienda)
  useEffect(() => {
    revisar();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') revisar(); });
    return () => sub.remove();
  }, [revisar]);

  async function permitir() {
    const ok = await fuente.pedirPermiso().catch(() => false);
    await revisar();
    if (ok) onConectada();
  }

  if (!estado || estado === DISPONIBILIDAD.NO_SOPORTADO) return null;
  if (estado === DISPONIBILIDAD.LISTO) return <Parrafo suave>Presión del reloj conectada.</Parrafo>;
  if (pospuesta && !mostrar) {
    return <Boton titulo="Conectar la presión del reloj" variante="secundario" onPress={() => setMostrar(true)} />;
  }

  return (
    <View style={styles.tarjeta}>
      <Parrafo>Si te medís la presión con tu reloj Samsung, la app puede enviarla a tus acompañantes.</Parrafo>
      <Parrafo suave>{LEYENDA}</Parrafo>
      {estado === DISPONIBILIDAD.NO_INSTALADO ? (
        <>
          <Parrafo>Para eso hace falta la aplicación Health Connect.</Parrafo>
          <Boton titulo="Instalar Health Connect" onPress={() => fuente.abrirInstalacion()} />
        </>
      ) : (
        <>
          <Parrafo>Te vamos a pedir permiso solo para leer la presión. Nada más.</Parrafo>
          <Boton titulo="Permitir leer la presión" onPress={permitir} />
        </>
      )}
      <Boton titulo="Ahora no" variante="secundario" onPress={() => { setMostrar(false); onPosponer(); }} />
    </View>
  );
}

const crearEstilos = ({ colors }) => StyleSheet.create({
  tarjeta: { gap: 12, padding: 16, borderRadius: 12, backgroundColor: colors.tarjeta },
});
