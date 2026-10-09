// Pantalla principal del adulto mayor: tomas y citas del día
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Link, Stack } from 'expo-router';
import { useAuth } from '../../auth/AuthContext';
import { endpoints } from '../../services';
import { mensajeDeError } from '../../errores';
import { aFilaLocal, rangoDelDia } from '../../feed/mapeo';
import { TarjetaRecordatorio } from '../../feed/TarjetaRecordatorio';
import { Boton, Mensaje, Parrafo, Titulo } from '../../ui/components';
import { colors } from '../../ui/theme';

export default function Hoy() {
  const { user, signOut } = useAuth();
  const [filas, setFilas] = useState([]);
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const { desde, hasta } = rangoDelDia();
      const feed = await endpoints.feed(user.id, { from: desde, to: hasta });
      setFilas(feed.map((i) => aFilaLocal(i, user.id, new Date().toISOString())));
      setError(null);
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setCargando(false);
    }
  }, [user.id]);

  useEffect(() => { cargar(); }, [cargar]);

  async function confirmar(fila) {
    try {
      await endpoints.confirm(user.id, fila.id, { canal: 'toque', confirmado_en: new Date().toISOString() });
      await cargar();
    } catch (err) {
      setError(mensajeDeError(err));
    }
  }

  const pendientes = filas.filter((f) => f.estado !== 'confirmado');
  const hechas = filas.filter((f) => f.estado === 'confirmado');

  return (
    <ScrollView
      style={{ backgroundColor: colors.fondo }}
      contentContainerStyle={styles.contenido}
      refreshControl={<RefreshControl refreshing={cargando} onRefresh={cargar} />}
    >
      <Stack.Screen options={{ title: 'Hoy' }} />
      <Titulo>Hola, {user.nombre_completo.split(' ')[0]}</Titulo>
      <Mensaje>{error}</Mensaje>

      {filas.length === 0 && !cargando ? <Parrafo>No tenés remedios ni citas para hoy.</Parrafo> : null}
      {pendientes.map((f) => <TarjetaRecordatorio key={f.id} fila={f} onConfirmar={confirmar} />)}
      {hechas.length ? <Parrafo suave>Hechos hoy</Parrafo> : null}
      {hechas.map((f) => <TarjetaRecordatorio key={f.id} fila={f} />)}

      <View style={styles.acciones}>
        <Link href="/medicamento-nuevo" asChild><Boton titulo="Agregar remedio" variante="secundario" /></Link>
        <Link href="/cita-nueva" asChild><Boton titulo="Agregar cita" variante="secundario" /></Link>
        <Link href="/vinculos" asChild><Boton titulo="Mis acompañantes" variante="secundario" /></Link>
        <Boton titulo="Salir" variante="peligro" onPress={signOut} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  contenido: { padding: 20, gap: 16 },
  acciones: { gap: 12, marginTop: 12 },
});
