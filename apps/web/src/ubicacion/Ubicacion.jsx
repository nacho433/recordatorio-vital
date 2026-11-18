// Fase 6U.5: ubicación del TELÉFONO de la persona en el panel (docs/fase-6u-ubicacion.md).
// - El permiso "Puede ver mi ubicación" es por acompañante, con su procedencia.
//   Quien tiene gestion_completa puede activarlo o desactivarlo como apoyo; la
//   persona siempre puede desactivarlo desde su app (autonomía primero, §4).
// - "Ver ubicación" pide la posición y espera en vivo (health.ubicacion_lista)
//   con un sondeo de respaldo, hasta 60 s. Si no llega, muestra la última
//   conocida con su antigüedad. Es de mejor esfuerzo, nunca una garantía.
// - El mapa (OpenStreetMap) se abre solo con un clic explícito: la página no
//   carga mapas ni scripts de terceros. Las coordenadas no se muestran en texto.
import { useCallback, useEffect, useRef, useState } from 'react';
import { mensajeDeError } from '@rv/client';
import { useEndpoints } from '../servicios-contexto';
import { useEventosDe } from '../tiempoReal/TiempoReal';
import { enlaceMapa, fechaHora, hora } from '../formato';
import { Boton, Mensaje } from '../ui/componentes';

export const ESPERA_MS = 60000;
export const SONDEO_MS = 5000;
export const EVENTO_LISTA = 'health.ubicacion_lista';

export const TEXTO_LIMITE_PANEL =
  'Es la ubicación del teléfono, no necesariamente la de la persona. Si el teléfono está apagado, sin señal o el sistema lo demora, '
  + 'puede no responder: en ese caso se muestra la última ubicación conocida. No reemplaza otras medidas de cuidado.';

// "hace 3 min", "hace 2 h", "hace 4 días"
export function antiguedad(iso, ahora = Date.now()) {
  const min = Math.max(0, Math.round((ahora - Date.parse(iso)) / 60000));
  if (min < 1) return 'hace menos de un minuto';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} días`;
}

function EnlaceMapa({ ubicacion }) {
  return (
    <a href={enlaceMapa(ubicacion)} target="_blank" rel="noopener noreferrer">
      Ver en el mapa<span className="solo-lector"> (se abre en una pestaña nueva, en OpenStreetMap)</span>
    </a>
  );
}

function Posicion({ ubicacion, titulo }) {
  return (
    <p>
      {titulo}: <strong>{antiguedad(ubicacion.obtenida_en)}</strong> ({hora(ubicacion.obtenida_en)}).{' '}
      <EnlaceMapa ubicacion={ubicacion} />
    </p>
  );
}

// fase: inicial | buscando | lista | sin_respuesta
export function VerUbicacion({ adultoId, nombre, esperaMs = ESPERA_MS, sondeoMs = SONDEO_MS }) {
  const endpoints = useEndpoints();
  const [fase, setFase] = useState('inicial');
  const [ubicacion, setUbicacion] = useState(null);
  const [error, setError] = useState(null);
  const pedidoRef = useRef(null);

  // true si el pedido ya se respondió (y deja la posición lista)
  const consultar = useCallback(async () => {
    const pedidoId = pedidoRef.current;
    if (!pedidoId) return false;
    const r = await endpoints.ubicacion(adultoId, { pedidoId });
    if (pedidoRef.current !== pedidoId) return false; // llegó tarde, ya hay otro pedido
    if (r.pedido?.estado === 'respondido' && r.ubicacion) {
      setUbicacion(r.ubicacion);
      setFase('lista');
      pedidoRef.current = null;
      return true;
    }
    return false;
  }, [endpoints, adultoId]);

  // Espera: sondeo de respaldo (por si el tiempo real está desconectado) y tope de 60 s
  useEffect(() => {
    if (fase !== 'buscando') return undefined;
    const sondeo = setInterval(() => { consultar().catch(() => {}); }, sondeoMs);
    const tope = setTimeout(async () => {
      try {
        if (await consultar()) return;
        const r = await endpoints.ubicacion(adultoId);
        setUbicacion(r.ubicacion);
      } catch (err) {
        setError(mensajeDeError(err));
      }
      pedidoRef.current = null;
      setFase('sin_respuesta');
    }, esperaMs);
    return () => { clearInterval(sondeo); clearTimeout(tope); };
  }, [fase, consultar, endpoints, adultoId, esperaMs, sondeoMs]);

  // En vivo: el teléfono respondió este pedido
  useEventosDe([adultoId], (evento) => {
    if (evento.tipo === EVENTO_LISTA && evento.pedido_id === pedidoRef.current) consultar().catch(() => {});
  });

  async function pedir() {
    setError(null);
    setUbicacion(null);
    try {
      const pedido = await endpoints.pedirUbicacion(adultoId);
      pedidoRef.current = pedido.id;
      setFase('buscando');
      if (pedido.estado === 'respondido') await consultar();
    } catch (err) {
      pedidoRef.current = null;
      setFase('inicial');
      setError(err?.status === 403 ? 'Ya no tenés permiso para ver su ubicación.' : mensajeDeError(err));
    }
  }

  return (
    <div className="ubicacion">
      {fase === 'inicial' ? (
        <>
          <Boton onClick={pedir}>Ver ubicación del teléfono</Boton>
          <p className="suave">Le avisamos a {nombre} que consultaste su ubicación.</p>
        </>
      ) : null}
      <p role="status" aria-live="polite">
        {fase === 'buscando' ? `Buscando el teléfono de ${nombre}… (hasta 1 minuto)` : null}
      </p>
      {fase === 'lista' && ubicacion ? <Posicion ubicacion={ubicacion} titulo="Ubicación del teléfono" /> : null}
      {fase === 'sin_respuesta' ? (
        ubicacion
          ? (
            <>
              <p>El teléfono no respondió todavía.</p>
              <Posicion ubicacion={ubicacion} titulo="Última ubicación conocida" />
            </>
          )
          : <p>El teléfono no respondió y no hay una ubicación anterior.</p>
      ) : null}
      {fase === 'lista' || fase === 'sin_respuesta' ? (
        <Boton variante="secundario" onClick={pedir}>Volver a pedir</Boton>
      ) : null}
      <Mensaje>{error}</Mensaje>
      <p className="suave">{TEXTO_LIMITE_PANEL}</p>
    </div>
  );
}

// Caídas: una caída reciente (no atendida) sin ubicación se completa cuando
// responde el teléfono. Quien tiene el permiso se entera en vivo
// (health.ubicacion_lista); un acompañante de solo lectura no recibe ese evento,
// pero la caída igual le muestra la ubicación (excepción de emergencia, §4 bis):
// por eso se vuelve a consultar cada 10 s durante 3 minutos.
export const ESPERA_UBICACION_CAIDA_MS = 3 * 60 * 1000;
export const REVISAR_CAIDA_MS = 10000;

export function useCompletarUbicacionDeCaidas(caidas, recargar, { cadaMs = REVISAR_CAIDA_MS, esperaMs = ESPERA_UBICACION_CAIDA_MS } = {}) {
  const esperando = Boolean(caidas?.some((c) => !c.ubicacion && c.estado !== 'resuelto'
    && Date.now() - Date.parse(c.detectado_en) < esperaMs));
  useEffect(() => {
    if (!esperando) return undefined;
    const t = setTimeout(() => { recargar(); }, cadaMs);
    return () => clearTimeout(t);
  }, [esperando, caidas, recargar, cadaMs]);
}

// Procedencia del consentimiento, vista desde el acompañante
export function procedencia(rel, yoId) {
  if (!rel.puede_ver_ubicacion) return null;
  const cuando = rel.consentimiento_en ? ` el ${fechaHora(rel.consentimiento_en)}` : '';
  if (rel.consentimiento_por === rel.adulto_mayor_id) return `Lo activó ${rel.adulto_mayor_nombre}${cuando}.`;
  if (rel.consentimiento_por === yoId) return `Lo activaste vos, como apoyo${cuando}. ${rel.adulto_mayor_nombre} puede desactivarlo cuando quiera.`;
  return `Lo activó ${rel.consentimiento_por_nombre ?? 'otro acompañante'}, como apoyo${cuando}.`;
}

// Sección completa: permiso (con procedencia y, con gestion_completa, el cambio) y "Ver ubicación"
export function SeccionUbicacion({ rel, yoId, gestiona, onCambio }) {
  const endpoints = useEndpoints();
  const [error, setError] = useState(null);
  const [cambiando, setCambiando] = useState(false);
  const nombre = rel.adulto_mayor_nombre;

  async function cambiar(puede) {
    const texto = puede
      ? `¿Activar el permiso de ubicación en nombre de ${nombre}, como apoyo? Queda registrado que lo activaste vos, y ${nombre} recibe un aviso cada vez que consultás su ubicación y puede desactivarlo cuando quiera.`
      : '¿Desactivar el permiso de ubicación? Dejás de poder consultar dónde está el teléfono.';
    if (!window.confirm(texto)) return;
    setError(null);
    setCambiando(true);
    try {
      await endpoints.cambiarPermisoUbicacion(rel.id, puede);
      await onCambio?.();
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setCambiando(false);
    }
  }

  return (
    <section aria-labelledby="titulo-ubicacion" className="tarjeta">
      <h2 id="titulo-ubicacion">Ubicación del teléfono</h2>
      {rel.puede_ver_ubicacion ? (
        <>
          <p className="suave">{procedencia(rel, yoId)}</p>
          <VerUbicacion adultoId={rel.adulto_mayor_id} nombre={nombre} />
          {gestiona ? <Boton variante="secundario" cargando={cambiando} onClick={() => cambiar(false)}>Desactivar el permiso</Boton> : null}
        </>
      ) : (
        <>
          <p>{nombre} no te dio permiso para ver la ubicación de su teléfono. Lo puede activar desde su app, en «Mis acompañantes».</p>
          {gestiona ? <Boton variante="secundario" cargando={cambiando} onClick={() => cambiar(true)}>Activar como apoyo</Boton> : null}
          <p className="suave">Si se detecta una caída, la ubicación de ese momento se comparte con todos sus acompañantes (excepción por emergencia).</p>
        </>
      )}
      <Mensaje>{error}</Mensaje>
    </section>
  );
}
