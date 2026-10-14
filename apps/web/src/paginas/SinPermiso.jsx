import { Link } from 'react-router';

export function SinPermiso({ adultoId }) {
  return (
    <>
      <h1>No tenés permiso para hacer cambios</h1>
      <p>
        La persona te dio permiso para ver, no para cargar ni modificar. Puede cambiarlo desde su app,
        en «Mis acompañantes».
      </p>
      <p><Link to={adultoId ? `/personas/${adultoId}` : '/'}>Volver</Link></p>
    </>
  );
}
