// Detalle de una persona acompañada: su día, sus remedios y sus próximas citas.
// En esta etapa es solo lectura; la gestión remota llega en la 4.3.
import { Link, useParams } from 'react-router';
import { aFilaLocal, rangoDelDia } from '@rv/client';
import { useAuth } from '@rv/client/react';
import { useEndpoints } from '../servicios-contexto';
import { useDatos } from '../useDatos';
import { diasDeLaSemana, ESTADOS_TOMA, fechaHora, hora, PERMISOS } from '../formato';
import { Mensaje } from '../ui/componentes';

async function cargarPersona(endpoints, cuidadorId, adultoId) {
  const rels = await endpoints.relationships();
  const rel = rels.find((r) => r.cuidador_id === cuidadorId && r.adulto_mayor_id === adultoId && r.estado === 'activo');
  if (!rel) return { rel: null };
  const { desde, hasta } = rangoDelDia();
  const [feed, remedios, citas] = await Promise.all([
    endpoints.feed(adultoId, { from: desde, to: hasta }),
    endpoints.medications(adultoId),
    endpoints.appointments(adultoId, { from: new Date().toISOString() }),
  ]);
  return {
    rel,
    filas: feed.map((i) => aFilaLocal(i, adultoId, desde)),
    remedios,
    citas: citas.filter((c) => c.estado !== 'cancelada'),
  };
}

export function Persona() {
  const { id } = useParams();
  const { user } = useAuth();
  const endpoints = useEndpoints();
  const { datos, error, cargando } = useDatos(() => cargarPersona(endpoints, user.id, id), [endpoints, user.id, id]);

  if (cargando && !datos) return <p role="status">Cargando…</p>;
  if (error) return <Mensaje>{error}</Mensaje>;
  if (!datos?.rel) {
    return (
      <>
        <h1>No tenés acceso a esta persona</h1>
        <p>Solo podés ver a quienes aceptaron tu invitación. <Link to="/">Volver</Link></p>
      </>
    );
  }

  const { rel, filas, remedios, citas } = datos;
  return (
    <>
      <p><Link to="/">← Personas</Link></p>
      <h1>{rel.adulto_mayor_nombre}</h1>
      <p className="suave">Tu permiso: {PERMISOS[rel.nivel_permiso]}</p>

      <section aria-labelledby="titulo-hoy" className="tarjeta">
        <h2 id="titulo-hoy">Hoy</h2>
        {filas.length === 0 ? <p>No tiene remedios ni citas para hoy.</p> : (
          <table className="tabla">
            <caption className="solo-lector">Recordatorios de hoy</caption>
            <thead><tr><th scope="col">Hora</th><th scope="col">Qué</th><th scope="col">Estado</th></tr></thead>
            <tbody>
              {filas.map((f) => {
                const e = f.tipo_origen === 'cita' ? { texto: 'Aviso de cita', clase: '' } : ESTADOS_TOMA[f.estado];
                return (
                  <tr key={f.id}>
                    <td>{hora(f.programado_para)}</td>
                    <td>{f.titulo}</td>
                    <td><span className={`etiqueta ${e.clase}`}>{e.texto}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section aria-labelledby="titulo-remedios" className="tarjeta">
        <h2 id="titulo-remedios">Remedios</h2>
        {remedios.length === 0 ? <p>No tiene remedios cargados.</p> : (
          <ul className="lista">
            {remedios.map((m) => (
              <li key={m.id}>
                <strong>{m.nombre}</strong>{m.dosis ? ` — ${m.dosis}` : ''}
                <div className="suave">
                  {m.horarios.map((h) => `${h.hora} (${diasDeLaSemana(h.dias_semana)})`).join(' · ')}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="titulo-citas" className="tarjeta">
        <h2 id="titulo-citas">Próximas citas y estudios</h2>
        {citas.length === 0 ? <p>No tiene citas próximas.</p> : (
          <ul className="lista">
            {citas.map((c) => (
              <li key={c.id}>
                <strong>{c.titulo}</strong> — {fechaHora(c.fecha_hora)}
                {c.lugar ? <div className="suave">{c.lugar}</div> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
