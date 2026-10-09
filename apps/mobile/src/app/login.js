import { useState } from 'react';
import { Link, Redirect, Stack } from 'expo-router';
import { useAuth } from '../auth/AuthContext';
import { mensajeDeError } from '../errores';
import { Boton, Campo, Mensaje, Pantalla, Titulo } from '../ui/components';

export default function Login() {
  const { status, signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);

  if (status === 'signedIn') return <Redirect href="/" />;

  async function ingresar() {
    setError(null);
    setCargando(true);
    try {
      await signIn(email, password);
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setCargando(false);
    }
  }

  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Ingresar' }} />
      <Titulo>Recordatorio Vital</Titulo>
      <Campo etiqueta="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
      <Campo etiqueta="Contraseña" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
      <Mensaje>{error}</Mensaje>
      <Boton titulo="Ingresar" onPress={ingresar} cargando={cargando} deshabilitado={!email || !password} />
      <Link href="/registro" asChild>
        <Boton titulo="Crear una cuenta" variante="secundario" />
      </Link>
    </Pantalla>
  );
}
