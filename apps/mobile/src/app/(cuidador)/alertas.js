// Alertas recibidas por el cuidador (historial de los últimos 7 días)
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useAuth } from '@rv/client/react';
import { endpoints } from '../../services';
import { mensajeDeError, describirAviso } from '@rv/client';
import { Mensaje, Parrafo, Titulo } from '../../ui/components';
import { useEstilos, useTema } from '../../ui/tema';
import { useMargenInferior } from '../../ui/margenes';

export default function Alertas() {
  const styles = useEstilos(crearEstilos);
  const { margen } = useMargenInferior(20);
  const { colors } = useTema();
  const { user } = useAuth();
  const [avisos, setAvisos] = useState([]);
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      setAvisos(await endpoints.notificationLog(user.id));
      setError(null);
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setCargando(false);
    }
  }, [user.id]);

  useEffect(() => { cargar(); }, [cargar]);

  return (
    <ScrollView
      style={{ backgroundColor: colors.fondo }}
      contentContainerStyle={[styles.contenido, { paddingBottom: margen }]}
      refreshControl={<RefreshControl refreshing={cargando} onRefresh={cargar} />}
    >
      <Stack.Screen options={{ title: 'Alertas' }} />
      <Titulo>Alertas de los últimos 7 días</Titulo>
      <Mensaje>{error}</Mensaje>
      {avisos.length === 0 && !cargando ? <Parrafo>No recibiste alertas.</Parrafo> : null}
      {avisos.map((a) => {
        const d = describirAviso(a);
        return (
          <View
            key={a.id}
            accessible
            accessibilityLabel={`${d.titulo}, ${d.cuando}, ${d.estado}`}
            style={[styles.aviso, d.urgente && styles.urgente]}
          >
            <Text style={styles.titulo}>{d.titulo}</Text>
            <Text style={styles.detalle}>{d.cuando}</Text>
            <Text style={styles.detalle}>{d.estado}</Text>
          </View>
        );
      })}
    </ScrollView>
  );
}

const crearEstilos = ({ colors, font }) => StyleSheet.create({
  contenido: { padding: 20, gap: 12 },
  aviso: { borderRadius: 14, padding: 16, gap: 4, backgroundColor: colors.avisoFondo },
  urgente: { backgroundColor: colors.alertaFondo },
  titulo: { fontSize: font.grande, fontWeight: '700', color: colors.texto },
  detalle: { fontSize: font.normal, color: colors.textoSuave },
});
