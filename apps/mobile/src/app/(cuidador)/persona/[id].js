// El día de una persona acompañada (solo lectura). El gateway verifica que haya
// un vínculo activo; en esta fase el cuidador no confirma tomas por la persona.
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { endpoints } from '../../../services';
import { mensajeDeError, aFilaLocal, rangoDelDia } from '@rv/client';
import { TarjetaRecordatorio } from '../../../feed/TarjetaRecordatorio';
import { Mensaje, Parrafo, Titulo } from '../../../ui/components';
import { useEstilos, useTema } from '../../../ui/tema';
import { useMargenInferior } from '../../../ui/margenes';

export default function Persona() {
  const styles = useEstilos(crearEstilos);
  const { margen } = useMargenInferior(20);
  const { colors } = useTema();
  const { id, nombre } = useLocalSearchParams();
  const [filas, setFilas] = useState([]);
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const { desde, hasta } = rangoDelDia();
      const feed = await endpoints.feed(id, { from: desde, to: hasta });
      setFilas(feed.map((i) => aFilaLocal(i, id, new Date().toISOString())));
      setError(null);
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setCargando(false);
    }
  }, [id]);

  useEffect(() => { cargar(); }, [cargar]);

  return (
    <ScrollView
      style={{ backgroundColor: colors.fondo }}
      contentContainerStyle={[styles.contenido, { paddingBottom: margen }]}
      refreshControl={<RefreshControl refreshing={cargando} onRefresh={cargar} />}
    >
      <Stack.Screen options={{ title: nombre || 'Su día' }} />
      <Titulo>{nombre ? `El día de ${nombre}` : 'Su día'}</Titulo>
      <Mensaje>{error}</Mensaje>
      {filas.length === 0 && !cargando && !error ? <Parrafo>No tiene remedios ni citas para hoy.</Parrafo> : null}
      {filas.map((f) => <TarjetaRecordatorio key={f.id} fila={f} soloLectura />)}
    </ScrollView>
  );
}

const crearEstilos = ({ espacio }) => StyleSheet.create({
  contenido: { padding: 20, gap: espacio },
});
