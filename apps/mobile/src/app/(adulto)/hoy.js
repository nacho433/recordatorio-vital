// Pantalla principal del adulto mayor: tomas y citas del día.
// Lee del teléfono (SQLite), así funciona sin conexión; confirmar es local y
// se sube cuando haya red.
import { useCallback, useEffect, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Link, router, Stack } from 'expo-router';
import { useAuth } from '@rv/client/react';
import { motor } from '../../sync';
import { abrirAjusteAlarmaExacta, debeOfrecerAlarmaExacta } from '../../sync/permisos';
import { rangoDelDia } from '@rv/client';
import { TarjetaRecordatorio } from '../../feed/TarjetaRecordatorio';
import { EstadoSync } from '../../feed/EstadoSync';
import { Boton, Mensaje, Parrafo, Titulo } from '../../ui/components';
import { colors } from '../../ui/theme';

export default function Hoy() {
  const { user, signOut } = useAuth();
  const [filas, setFilas] = useState([]);
  const [estado, setEstado] = useState(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [ofrecerAlarma, setOfrecerAlarma] = useState(false);

  const cargar = useCallback(async () => {
    const { desde, hasta } = rangoDelDia();
    setFilas(await motor.filasDelRango(user.id, desde, hasta));
    setEstado(await motor.estado());
  }, [user.id]);

  useEffect(() => {
    cargar();
    debeOfrecerAlarmaExacta().then(setOfrecerAlarma).catch(() => {});
    return motor.suscribir(cargar);
  }, [cargar]);

  async function sincronizar() {
    setSincronizando(true);
    await motor.sincronizar().catch(() => {});
    setSincronizando(false);
  }

  async function salir() {
    await motor.sincronizar().catch(() => {});
    const { pendientes } = await motor.estado();
    if (!pendientes) return signOut();
    Alert.alert(
      'Hay confirmaciones sin enviar',
      `${pendientes} ${pendientes === 1 ? 'confirmación todavía no llegó' : 'confirmaciones todavía no llegaron'} al servidor. Si salís ahora se pierden. Conectate a internet y esperá un momento.`,
      [{ text: 'Quedarme', style: 'cancel' }, { text: 'Salir igual', style: 'destructive', onPress: signOut }],
    );
  }

  const pendientes = filas.filter((f) => f.estado !== 'confirmado');
  const hechas = filas.filter((f) => f.estado === 'confirmado');

  return (
    <ScrollView
      style={{ backgroundColor: colors.fondo }}
      contentContainerStyle={styles.contenido}
      refreshControl={<RefreshControl refreshing={sincronizando} onRefresh={sincronizar} />}
    >
      <Stack.Screen options={{ title: 'Hoy' }} />
      <Titulo>Hola, {user.nombre_completo.split(' ')[0]}</Titulo>
      <EstadoSync estado={estado} />

      {ofrecerAlarma ? (
        <View style={styles.permiso}>
          <Mensaje tipo="aviso">Para que tus recordatorios suenen justo a horario, el teléfono necesita un permiso de alarmas.</Mensaje>
          <Boton
            titulo="Dar permiso de alarmas"
            onPress={async () => { await abrirAjusteAlarmaExacta().catch(() => {}); setOfrecerAlarma(false); }}
          />
        </View>
      ) : null}

      {filas.length === 0 ? <Parrafo>No tenés remedios ni citas para hoy.</Parrafo> : null}
      {pendientes.map((f) => (
        <TarjetaRecordatorio
          key={f.id}
          fila={f}
          onConfirmar={(x) => motor.confirmar(x.id)}
          onVoz={(x) => router.push(`/voz/${x.id}`)}
        />
      ))}
      {hechas.length ? <Parrafo suave>Hechos hoy</Parrafo> : null}
      {hechas.map((f) => <TarjetaRecordatorio key={f.id} fila={f} />)}

      <View style={styles.acciones}>
        <Link href="/medicamento-nuevo" asChild><Boton titulo="Agregar remedio" variante="secundario" /></Link>
        <Link href="/cita-nueva" asChild><Boton titulo="Agregar cita" variante="secundario" /></Link>
        <Link href="/vinculos" asChild><Boton titulo="Mis acompañantes" variante="secundario" /></Link>
        <Boton titulo="Salir" variante="peligro" onPress={salir} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  contenido: { padding: 20, gap: 16 },
  acciones: { gap: 12, marginTop: 12 },
  permiso: { gap: 10 },
});
