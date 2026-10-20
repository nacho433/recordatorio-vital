// Pantalla principal del cuidador: personas que acompaña e invitación por email
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Link, router, Stack } from 'expo-router';
import { useAuth } from '@rv/client/react';
import { endpoints } from '../../services';
import { mensajeDeError, separarVinculos } from '@rv/client';
import { Boton, Campo, Mensaje, Opciones, Pantalla, Parrafo, Titulo } from '../../ui/components';
import { useEstilos } from '../../ui/tema';

const PERMISOS = [
  { valor: 'lectura', etiqueta: 'Solo ver' },
  { valor: 'gestion_completa', etiqueta: 'Ver y ayudar a cargar' },
];

export default function Personas() {
  const styles = useEstilos(crearEstilos);
  const { user, signOut } = useAuth();
  const [vinculos, setVinculos] = useState({ activos: [], pendientes: [] });
  const [email, setEmail] = useState('');
  const [permiso, setPermiso] = useState('lectura');
  const [error, setError] = useState(null);
  const [ok, setOk] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setVinculos(separarVinculos(await endpoints.relationships(), user.id));
      setError(null);
    } catch (err) {
      setError(mensajeDeError(err));
    }
  }, [user.id]);

  useEffect(() => { cargar(); }, [cargar]);

  async function invitar() {
    setEnviando(true);
    setError(null);
    setOk(null);
    try {
      await endpoints.invite(email.trim().toLowerCase(), permiso);
      setOk('Invitación enviada. La persona tiene que aceptarla desde su app.');
      setEmail('');
      await cargar();
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Mis personas' }} />
      <Titulo>Personas que acompañás</Titulo>
      <Mensaje>{error}</Mensaje>

      {vinculos.activos.length === 0 ? <Parrafo>Todavía no acompañás a nadie.</Parrafo> : null}
      {vinculos.activos.map((r) => (
        <Pressable
          key={r.id}
          accessibilityRole="button"
          accessibilityLabel={`Ver el día de ${r.adulto_mayor_nombre}`}
          onPress={() => router.push({ pathname: '/persona/[id]', params: { id: r.adulto_mayor_id, nombre: r.adulto_mayor_nombre } })}
          style={styles.persona}
        >
          <Text style={styles.nombre}>{r.adulto_mayor_nombre}</Text>
          <Text style={styles.detalle}>{PERMISOS.find((p) => p.valor === r.nivel_permiso)?.etiqueta} · Ver su día ›</Text>
        </Pressable>
      ))}
      {vinculos.pendientes.map((r) => (
        <View key={r.id} style={[styles.persona, styles.pendiente]}>
          <Text style={styles.nombre}>{r.adulto_mayor_nombre}</Text>
          <Text style={styles.detalle}>Esperando que acepte la invitación</Text>
        </View>
      ))}

      <Link href="/alertas" asChild><Boton titulo="Ver alertas recibidas" /></Link>
      <Link href="/accesibilidad" asChild><Boton titulo="Tamaño y contraste" variante="secundario" /></Link>

      <Titulo>Invitar a una persona</Titulo>
      <Campo etiqueta="Email de la persona" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
      <Opciones etiqueta="¿Qué vas a poder hacer?" opciones={PERMISOS} valor={permiso} onChange={setPermiso} />
      <Parrafo suave>La persona decide al aceptar y puede cambiarlo cuando quiera.</Parrafo>
      <Mensaje tipo="ok">{ok}</Mensaje>
      <Boton titulo="Enviar invitación" onPress={invitar} cargando={enviando} deshabilitado={!email.trim()} />

      <Boton titulo="Salir" variante="peligro" onPress={signOut} />
    </Pantalla>
  );
}

const crearEstilos = ({ colors, font, TOUCH_MIN, bordeAncho }) => StyleSheet.create({
  persona: {
    minHeight: TOUCH_MIN, borderRadius: 14, padding: 16, gap: 4,
    backgroundColor: colors.tarjeta, borderWidth: bordeAncho - 1, borderColor: colors.bordeTarjeta,
  },
  pendiente: { backgroundColor: colors.avisoFondo },
  nombre: { fontSize: font.grande, fontWeight: '700', color: colors.texto },
  detalle: { fontSize: font.normal, color: colors.textoSuave },
});
