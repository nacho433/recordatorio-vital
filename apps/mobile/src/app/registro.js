import { useState } from 'react';
import { Redirect, Stack } from 'expo-router';
import { useAuth } from '../auth/AuthContext';
import { mensajeDeError } from '../errores';
import { validarRegistro } from '../validaciones';
import { Boton, Campo, Mensaje, Opciones, Pantalla, Parrafo, Titulo } from '../ui/components';

export default function Registro() {
  const { status, signUp } = useAuth();
  const [form, setForm] = useState({ nombre_completo: '', email: '', password: '', rol: 'adulto_mayor' });
  const [errores, setErrores] = useState({});
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  if (status === 'signedIn') return <Redirect href="/" />;

  async function crear() {
    const e = validarRegistro(form);
    setErrores(e);
    if (Object.keys(e).length) return;
    setError(null);
    setCargando(true);
    try {
      await signUp({ ...form, email: form.email.trim().toLowerCase(), nombre_completo: form.nombre_completo.trim() });
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setCargando(false);
    }
  }

  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Crear cuenta' }} />
      <Titulo>Crear una cuenta</Titulo>
      <Opciones
        etiqueta="¿Quién va a usar la app?"
        valor={form.rol}
        onChange={set('rol')}
        opciones={[{ valor: 'adulto_mayor', etiqueta: 'Yo, para mis recordatorios' }, { valor: 'cuidador', etiqueta: 'Acompaño a alguien' }]}
      />
      <Campo etiqueta="Nombre y apellido" value={form.nombre_completo} onChangeText={set('nombre_completo')} error={errores.nombre_completo} autoComplete="name" />
      <Campo etiqueta="Email" value={form.email} onChangeText={set('email')} error={errores.email} autoCapitalize="none" keyboardType="email-address" />
      <Campo etiqueta="Contraseña" value={form.password} onChangeText={set('password')} error={errores.password} secureTextEntry autoComplete="new-password" />
      <Parrafo suave>La contraseña debe tener al menos 8 caracteres.</Parrafo>
      <Mensaje>{error}</Mensaje>
      <Boton titulo="Crear cuenta" onPress={crear} cargando={cargando} />
    </Pantalla>
  );
}
