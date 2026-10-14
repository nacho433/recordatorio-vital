// Alta de una cuenta de cuidador. Los adultos mayores se registran desde la app.
import { useState } from 'react';
import { Link, Navigate } from 'react-router';
import { mensajeDeError, validarRegistro } from '@rv/client';
import { useAuth } from '@rv/client/react';
import { Boton, Campo, Mensaje } from '../ui/componentes';

export function Registro() {
  const { status, signUp } = useAuth();
  const [form, setForm] = useState({ nombre_completo: '', email: '', password: '' });
  const [errores, setErrores] = useState({});
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  if (status === 'signedIn') return <Navigate to="/" replace />;

  async function crear(e) {
    e.preventDefault();
    const v = validarRegistro(form);
    setErrores(v);
    if (Object.keys(v).length) return;
    setError(null);
    setCargando(true);
    try {
      await signUp({
        nombre_completo: form.nombre_completo.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        rol: 'cuidador',
      });
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setCargando(false);
    }
  }

  return (
    <main className="contenedor angosto">
      <h1>Crear una cuenta de acompañante</h1>
      <form onSubmit={crear} className="formulario" noValidate>
        <Campo etiqueta="Nombre y apellido" autoComplete="name" value={form.nombre_completo} onChange={set('nombre_completo')} error={errores.nombre_completo} />
        <Campo etiqueta="Email" type="email" autoComplete="email" value={form.email} onChange={set('email')} error={errores.email} />
        <Campo etiqueta="Contraseña (mínimo 8 caracteres)" type="password" autoComplete="new-password" value={form.password} onChange={set('password')} error={errores.password} />
        <Mensaje>{error}</Mensaje>
        <Boton type="submit" cargando={cargando}>Crear cuenta</Boton>
      </form>
      <p className="suave">Si sos quien toma los remedios, registrate desde la app en tu teléfono.</p>
      <p><Link to="/login">Ya tengo cuenta</Link></p>
    </main>
  );
}
