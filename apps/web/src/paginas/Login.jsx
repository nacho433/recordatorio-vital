import { useState } from 'react';
import { Link, Navigate } from 'react-router';
import { mensajeDeError } from '@rv/client';
import { useAuth } from '@rv/client/react';
import { Boton, Campo, Mensaje } from '../ui/componentes';

export function Login() {
  const { status, signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);

  if (status === 'signedIn') return <Navigate to="/" replace />;

  async function ingresar(e) {
    e.preventDefault();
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
    <main className="contenedor angosto">
      <h1>Recordatorio Vital</h1>
      <p className="suave">Panel para quienes acompañan</p>
      <form onSubmit={ingresar} className="formulario" noValidate>
        <Campo etiqueta="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <Campo etiqueta="Contraseña" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <Mensaje>{error}</Mensaje>
        <Boton type="submit" cargando={cargando} disabled={!email || !password}>Ingresar</Boton>
      </form>
      <p>¿No tenés cuenta? <Link to="/registro">Crear una cuenta de acompañante</Link></p>
    </main>
  );
}
