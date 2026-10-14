// Estructura del panel: encabezado con navegación y salida; protege por rol.
import { Navigate, NavLink, Outlet } from 'react-router';
import { useAuth } from '@rv/client/react';
import { Boton } from '../ui/componentes';
import { TiempoRealProvider, useTiempoReal } from '../tiempoReal/TiempoReal';

const TEXTO_CONEXION = { conectado: 'En vivo', reconectando: 'Reconectando…', desconectado: 'Sin conexión en vivo' };

function EstadoConexion() {
  const { estado } = useTiempoReal();
  return <span className={`conexion conexion-${estado}`} role="status">{TEXTO_CONEXION[estado]}</span>;
}

export function Marco() {
  const { status, user, signOut } = useAuth();

  if (status === 'loading') return <p className="contenedor" role="status">Cargando…</p>;
  if (status !== 'signedIn') return <Navigate to="/login" replace />;

  // El panel es para cuidadores; el adulto mayor usa la app en su teléfono
  if (user.rol !== 'cuidador') {
    return (
      <main className="contenedor angosto">
        <h1>Este panel es para quienes acompañan</h1>
        <p>Si sos quien toma los remedios, usá la app Recordatorio Vital en tu teléfono.</p>
        <Boton variante="secundario" onClick={signOut}>Salir</Boton>
      </main>
    );
  }

  return (
    <TiempoRealProvider>
      <a href="#contenido" className="saltar">Saltar al contenido</a>
      <header className="encabezado">
        <div className="contenedor encabezado-fila">
          <strong className="marca">Recordatorio Vital</strong>
          <nav aria-label="Principal">
            <NavLink to="/" end>Personas</NavLink>
            <NavLink to="/alertas">Alertas</NavLink>
          </nav>
          <EstadoConexion />
          <div className="usuario">
            <span>{user.nombre_completo}</span>
            <Boton variante="secundario" onClick={signOut}>Salir</Boton>
          </div>
        </div>
      </header>
      <main id="contenido" className="contenedor">
        <Outlet />
      </main>
    </TiempoRealProvider>
  );
}
