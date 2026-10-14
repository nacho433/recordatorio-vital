// Historial de alertas recibidas (últimos 7 días).
// notification_log no guarda el texto ni la persona (minimización de datos):
// el tipo se deduce con describirAviso (@rv/client, el mismo que usa la app).
import { describirAviso } from '@rv/client';
import { useAuth } from '@rv/client/react';
import { useEndpoints } from '../servicios-contexto';
import { useDatos } from '../useDatos';
import { Boton, Mensaje } from '../ui/componentes';
import { useEventosGlobales } from '../tiempoReal/TiempoReal';

export function Alertas() {
  const { user } = useAuth();
  const endpoints = useEndpoints();
  const { datos, error, cargando, recargar } = useDatos(() => endpoints.notificationLog(user.id), [endpoints, user.id]);
  // En vivo: cada aviso nuevo para este usuario actualiza la lista
  useEventosGlobales((e) => { if (e.tipo === 'notifications.enviada') recargar(); });

  return (
    <>
      <h1>Alertas de los últimos 7 días</h1>
      <Boton variante="secundario" onClick={recargar} cargando={cargando}>Actualizar</Boton>
      <Mensaje>{error}</Mensaje>
      {datos && datos.length === 0 ? <p>No recibiste alertas.</p> : null}
      {datos?.length ? (
        <table className="tabla">
          <caption className="solo-lector">Alertas recibidas</caption>
          <thead><tr><th scope="col">Cuándo</th><th scope="col">Aviso</th><th scope="col">Entrega</th></tr></thead>
          <tbody>
            {datos.map((a) => {
              const d = describirAviso(a);
              return (
                <tr key={a.id} className={d.urgente ? 'fila-urgente' : undefined}>
                  <td>{d.cuando}</td>
                  <td><strong>{d.titulo}</strong>{d.nivel > 1 ? ` (escalamiento nivel ${d.nivel})` : ''}</td>
                  <td>{d.estado}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}
    </>
  );
}
