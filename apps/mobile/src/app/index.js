// Pantalla provisoria de la etapa 3.0: verifica la conexión con el gateway.
// Se reemplaza por el login en la etapa 3.1.
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { checkGateway } from '../api/health';
import { API_URL } from '../config';

export default function Inicio() {
  const [estado, setEstado] = useState({ ok: null, detalle: 'Verificando…' });

  const verificar = useCallback(async () => {
    setEstado({ ok: null, detalle: 'Verificando…' });
    setEstado(await checkGateway());
  }, []);

  useEffect(() => { verificar(); }, [verificar]);

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: 'Recordatorio Vital' }} />
      <Text style={styles.label}>Servidor</Text>
      <Text style={styles.url}>{API_URL}</Text>
      <Text
        accessibilityLiveRegion="polite"
        style={[styles.estado, estado.ok === true && styles.ok, estado.ok === false && styles.error]}
      >
        {estado.ok === null ? estado.detalle : estado.ok ? `Conectado (${estado.detalle})` : estado.detalle}
      </Text>
      <Pressable accessibilityRole="button" onPress={verificar} style={styles.boton}>
        <Text style={styles.botonTexto}>Volver a verificar</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, gap: 16, justifyContent: 'center', backgroundColor: '#fff' },
  label: { fontSize: 20, color: '#333' },
  url: { fontSize: 18, color: '#555' },
  estado: { fontSize: 24, fontWeight: '600', color: '#333' },
  ok: { color: '#1b5e20' },
  error: { color: '#b71c1c' },
  boton: { minHeight: 56, borderRadius: 12, backgroundColor: '#0d47a1', alignItems: 'center', justifyContent: 'center' },
  botonTexto: { color: '#fff', fontSize: 20, fontWeight: '600' },
});
