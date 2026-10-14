// Dashboard: personas que acompaña el cuidador, con el resumen de su día,
// e invitación de una persona nueva.
import { useState } from 'react';
import { Link } from 'react-router';
import { aFilaLocal, mensajeDeError, rangoDelDia, resumenDelDia, separarVinculos } from '@rv/client';
import { useAuth } from '@rv/client/react';
import { useEndpoints } from '../servicios-contexto';
import { useDatos } from '../useDatos';
import { hora, PERMISOS } from '../formato';
import { Boton, Campo, Mensaje, Opciones } from '../ui/componentes';
import { useEventosDe } from '../tiempoReal/TiempoReal';
import { textoDeEvento } from '../tiempoReal/textosDeEventos';
import { Anuncios } from '../tiempoReal/Anuncios';

async function cargarPersonas(endpoints, userId) {
  const { activos, pendientes } = separarVinculos(await endpoints.relationships(), userId);
  const { desde, hasta } = rangoDelDia();
  const conResumen = await Promise.all(activos.map(async (rel) => {
    try {
      const feed = await endpoints.feed(rel.adulto_mayor_id, { from: desde, to: hasta });
      const filas = feed.map((i) => aFilaLocal(i, rel.adulto_mayor_id, desde));
      return { rel, resumen: resumenDelDia(filas) };
    } catch (err) {
      return { rel, error: mensajeDeError(err) };
    }
  }));
  return { activos: conResumen, pendientes };
}

function TarjetaPersona({ rel, resumen, error }) {
  return (
    <article className="tarjeta" aria-labelledby={`persona-${rel.id}`}>
      <h2 id={`persona-${rel.id}`}>{rel.adulto_mayor_nombre}</h2>
      <p className="suave">{PERMISOS[rel.nivel_permiso]}</p>
      {error ? <Mensaje>{error}</Mensaje> : null}
      {resumen ? (
        <>
          {resumen.total === 0 ? <p>Sin tomas para hoy.</p> : (
            <ul className="cifras" aria-label="Tomas de hoy">
              <li className="estado-ok"><strong>{resumen.confirmadas}</strong> tomadas</li>
              <li className="estado-pendiente"><strong>{resumen.pendientes}</strong> pendientes</li>
              <li className="estado-omitido"><strong>{resumen.omitidas}</strong> sin confirmar</li>
            </ul>
          )}
          {resumen.proxima ? <p>Próxima: {resumen.proxima.titulo} a las {hora(resumen.proxima.programado_para)}</p> : null}
        </>
      ) : null}
      <Link className="enlace-boton" to={`/personas/${rel.adulto_mayor_id}`}>Ver su día</Link>
    </article>
  );
}

function Invitar({ onInvitada }) {
  const endpoints = useEndpoints();
  const [email, setEmail] = useState('');
  const [permiso, setPermiso] = useState('lectura');
  const [error, setError] = useState(null);
  const [ok, setOk] = useState(null);
  const [enviando, setEnviando] = useState(false);

  async function invitar(e) {
    e.preventDefault();
    setError(null);
    setOk(null);
    setEnviando(true);
    try {
      await endpoints.invite(email.trim().toLowerCase(), permiso);
      setOk('Invitación enviada. La persona tiene que aceptarla desde su app.');
      setEmail('');
      onInvitada();
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section aria-labelledby="titulo-invitar" className="tarjeta">
      <h2 id="titulo-invitar">Invitar a una persona</h2>
      <form onSubmit={invitar} className="formulario">
        <Campo etiqueta="Email de la persona" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Opciones
          etiqueta="¿Qué vas a poder hacer?"
          nombre="permiso"
          valor={permiso}
          onChange={setPermiso}
          opciones={Object.entries(PERMISOS).map(([valor, etiqueta]) => ({ valor, etiqueta }))}
        />
        <p className="suave">La persona decide al aceptar y puede cambiarlo cuando quiera.</p>
        <Mensaje>{error}</Mensaje>
        <Mensaje tipo="ok">{ok}</Mensaje>
        <Boton type="submit" cargando={enviando} disabled={!email.trim()}>Enviar invitación</Boton>
      </form>
    </section>
  );
}

export function Inicio() {
  const { user } = useAuth();
  const endpoints = useEndpoints();
  const { datos, error, cargando, recargar } = useDatos(() => cargarPersonas(endpoints, user.id), [endpoints, user.id]);
  const [anuncio, setAnuncio] = useState(null);
  const [urgente, setUrgente] = useState(null);

  // En vivo: cualquier novedad de una persona acompañada actualiza el resumen
  const activos = datos?.activos ?? [];
  const nombres = Object.fromEntries(activos.map((p) => [p.rel.adulto_mayor_id, p.rel.adulto_mayor_nombre]));
  useEventosDe(activos.map((p) => p.rel.adulto_mayor_id), (evento) => {
    const t = textoDeEvento(evento, nombres[evento.adulto_id]);
    if (t) (t.urgente ? setUrgente : setAnuncio)(t.texto);
    recargar();
  });

  return (
    <>
      <h1>Personas que acompañás</h1>
      <Anuncios normal={anuncio} urgente={urgente} onCerrarUrgente={() => setUrgente(null)} />
      <Mensaje>{error}</Mensaje>
      {cargando && !datos ? <p role="status">Cargando…</p> : null}
      {datos && datos.activos.length === 0 ? <p>Todavía no acompañás a nadie. Invitá a una persona con su email.</p> : null}
      <div className="grilla">
        {datos?.activos.map((p) => <TarjetaPersona key={p.rel.id} {...p} />)}
      </div>
      {datos?.pendientes.length ? (
        <section aria-labelledby="titulo-pendientes">
          <h2 id="titulo-pendientes">Esperando que acepten</h2>
          <ul>{datos.pendientes.map((r) => <li key={r.id}>{r.adulto_mayor_nombre}</li>)}</ul>
        </section>
      ) : null}
      <Invitar onInvitada={recargar} />
    </>
  );
}
