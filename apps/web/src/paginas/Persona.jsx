// Detalle de una persona acompañada: su día, sus remedios, sus próximas citas
// y el tamaño y contraste de su teléfono (Fase 8.3).
// Con permiso gestion_completa se cargan y editan remedios y citas; con
// lectura solo se ven (el gateway lo exige igual en cada pedido).
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { aFilaLocal, mensajeDeError, periodoDeTratamiento, rangoDelDia } from '@rv/client';
import { useAuth } from '@rv/client/react';
import { useEndpoints } from '../servicios-contexto';
import { useDatos } from '../useDatos';
import { diasDeLaSemana, ESTADOS_TOMA, fechaHora, hora, PERMISOS } from '../formato';
import { Boton, Mensaje } from '../ui/componentes';
import { puedeGestionar } from '../usarVinculo';
import { useEventosDe } from '../tiempoReal/TiempoReal';
import { textoDeEvento } from '../tiempoReal/textosDeEventos';
import { Anuncios } from '../tiempoReal/Anuncios';
import { TamanoYContraste } from './TamanoYContraste';
import { SeccionUbicacion } from '../ubicacion/Ubicacion';

// Estado visible de una fila del día; una toma confirmada por voz lo indica
function estadoDeFila(f) {
  if (f.tipo_origen === 'cita') return { texto: 'Aviso de cita', clase: '' };
  const e = ESTADOS_TOMA[f.estado];
  if (f.estado === 'confirmado' && f.canal_confirmacion === 'voz') return { ...e, texto: 'Tomada (por voz)' };
  return e;
}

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
  const { datos, error, cargando, recargar } = useDatos(() => cargarPersona(endpoints, user.id, id), [endpoints, user.id, id]);
  const [errorAccion, setErrorAccion] = useState(null);
  const [anuncio, setAnuncio] = useState(null);
  const [urgente, setUrgente] = useState(null);

  // En vivo: las novedades de esta persona actualizan la pantalla
  useEventosDe(datos?.rel ? [id] : [], (evento) => {
    const t = textoDeEvento(evento, datos?.rel?.adulto_mayor_nombre);
    if (t) (t.urgente ? setUrgente : setAnuncio)(t.texto);
    recargar();
  });

  async function accion(confirmacion, fn) {
    if (!window.confirm(confirmacion)) return;
    setErrorAccion(null);
    try {
      await fn();
      await recargar();
    } catch (err) {
      setErrorAccion(mensajeDeError(err));
    }
  }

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
  const gestiona = puedeGestionar(rel);
  return (
    <>
      <p><Link to="/">← Personas</Link></p>
      <h1>{rel.adulto_mayor_nombre}</h1>
      <Anuncios normal={anuncio} urgente={urgente} onCerrarUrgente={() => setUrgente(null)} />
      <p className="suave">Tu permiso: {PERMISOS[rel.nivel_permiso]}</p>
      <p className="acciones">
        <Link to={`/personas/${rel.adulto_mayor_id}/reporte`}>Ver reporte de tomas</Link>
        <Link to={`/personas/${rel.adulto_mayor_id}/salud`}>Ver presión y caídas</Link>
        <Link to={`/personas/${rel.adulto_mayor_id}/avisos`}>Cómo y cuándo se avisa</Link>
      </p>
      <Mensaje>{errorAccion}</Mensaje>

      {/* Fase 6U.5: junto a los avisos en vivo (toma omitida, caída) */}
      <SeccionUbicacion rel={rel} yoId={user.id} gestiona={gestiona} onCambio={recargar} />

      <section aria-labelledby="titulo-hoy" className="tarjeta">
        <h2 id="titulo-hoy">Hoy</h2>
        {filas.length === 0 ? <p>No tiene remedios ni citas para hoy.</p> : (
          <table className="tabla">
            <caption className="solo-lector">Recordatorios de hoy</caption>
            <thead><tr><th scope="col">Hora</th><th scope="col">Qué</th><th scope="col">Estado</th></tr></thead>
            <tbody>
              {filas.map((f) => {
                const e = estadoDeFila(f);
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
        {gestiona ? <p><Link className="enlace-boton" to={`/personas/${rel.adulto_mayor_id}/remedios/nuevo`}>Agregar remedio</Link></p> : null}
        {remedios.length === 0 ? <p>No tiene remedios cargados.</p> : (
          <ul className="lista">
            {remedios.map((m) => {
              // Fase 5c: un tratamiento por un tiempo muestra su período; al
              // terminar no se borra (conserva el historial y la adherencia)
              const periodo = periodoDeTratamiento(m);
              return (
              <li key={m.id}>
                <strong>{m.nombre}</strong>{m.dosis ? ` — ${m.dosis}` : ''}
                {periodo.terminado ? <> <span className="etiqueta">Tratamiento terminado</span></> : null}
                <div className="suave">
                  {m.horarios.map((h) => `${h.hora} (${diasDeLaSemana(h.dias_semana)})`).join(' · ')}
                </div>
                {periodo.texto ? <div className="suave">{periodo.texto}</div> : null}
                {gestiona ? (
                  <div className="acciones">
                    <Link className="enlace-boton" to={`/personas/${rel.adulto_mayor_id}/remedios/${m.id}`} aria-label={`Editar ${m.nombre}`}>Editar</Link>
                    <Boton variante="peligro" aria-label={`Dar de baja ${m.nombre}`}
                      onClick={() => accion(`¿Dar de baja ${m.nombre}? Deja de recordarse, pero se conserva el historial.`, () => endpoints.deactivateMedication(rel.adulto_mayor_id, m.id))}>
                      Dar de baja
                    </Boton>
                  </div>
                ) : null}
              </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="titulo-citas" className="tarjeta">
        <h2 id="titulo-citas">Próximas citas y estudios</h2>
        {gestiona ? <p><Link className="enlace-boton" to={`/personas/${rel.adulto_mayor_id}/citas/nueva`}>Agregar cita</Link></p> : null}
        {citas.length === 0 ? <p>No tiene citas próximas.</p> : (
          <ul className="lista">
            {citas.map((c) => (
              <li key={c.id}>
                <strong>{c.titulo}</strong> — {fechaHora(c.fecha_hora)}
                {c.lugar ? <div className="suave">{c.lugar}</div> : null}
                {gestiona ? (
                  <div className="acciones">
                    <Link className="enlace-boton" to={`/personas/${rel.adulto_mayor_id}/citas/${c.id}`} aria-label={`Editar ${c.titulo}`}>Editar</Link>
                    <Boton variante="peligro" aria-label={`Cancelar ${c.titulo}`}
                      onClick={() => accion(`¿Cancelar la cita ${c.titulo}?`, () => endpoints.cancelAppointment(rel.adulto_mayor_id, c.id))}>
                      Cancelar cita
                    </Boton>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <TamanoYContraste adultoId={rel.adulto_mayor_id} nombre={rel.adulto_mayor_nombre} gestiona={gestiona} />
    </>
  );
}
