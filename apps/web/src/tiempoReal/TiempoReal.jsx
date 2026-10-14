// Tiempo real del panel (Socket.IO a través del gateway).
// - Conecta solo con sesión iniciada, con el access token vigente; si no hay
//   (p. ej. tras recargar la página) o el gateway lo rechaza, renueva la sesión
//   con el cliente compartido y reintenta.
// - Las pantallas se suscriben a las personas que muestran; el gateway decide
//   si hay permiso. Al reconectar se vuelven a pedir las suscripciones.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from '@rv/client/react';
import { endpoints, session } from '../servicios';

const BASE = import.meta.env.VITE_API_URL || undefined; // en desarrollo: mismo origen (proxy de Vite)

const dependenciasReales = {
  crearSocket: () => io(BASE, {
    auth: (cb) => cb({ token: session.getAccessToken() }),
    transports: ['websocket'],
    autoConnect: false,
  }),
  // Una llamada autenticada fuerza el refresh si no hay access token o venció
  renovarSesion: () => endpoints.me(),
  tieneToken: () => Boolean(session.getAccessToken()),
};

// Los tests inyectan un socket falso por este contexto
export const DependenciasTiempoReal = createContext(dependenciasReales);

const TiempoRealContext = createContext({ estado: 'desconectado', suscribir: () => () => {}, escucharGlobal: () => () => {} });

export function TiempoRealProvider({ children }) {
  const dependencias = useContext(DependenciasTiempoReal);
  const { status } = useAuth();
  const [estado, setEstado] = useState('desconectado');
  const socketRef = useRef(null);
  const porAdulto = useRef(new Map()); // adultoId → Set(fn)
  const globales = useRef(new Set());

  useEffect(() => {
    if (status !== 'signedIn') return undefined;
    let activo = true;
    const socket = dependencias.crearSocket();
    socketRef.current = socket;

    const despachar = (evento) => {
      porAdulto.current.get(evento.adulto_id)?.forEach((fn) => fn(evento));
      globales.current.forEach((fn) => fn(evento));
    };

    socket.on('connect', () => {
      setEstado('conectado');
      for (const adultoId of porAdulto.current.keys()) socket.emit('suscribir', { adultoId }, () => {});
    });
    socket.on('disconnect', () => { if (activo) setEstado('reconectando'); });
    socket.on('connect_error', async (err) => {
      setEstado('reconectando');
      if (err?.message === 'UNAUTHORIZED') {
        try {
          await dependencias.renovarSesion();
          if (activo) socket.connect();
        } catch {
          // sin red o sesión vencida: el cliente compartido ya maneja el cierre de sesión
        }
      }
    });
    socket.on('evento', despachar);
    socket.on('acceso_revocado', ({ adulto_id }) => despachar({ tipo: 'acceso_revocado', adulto_id }));

    (async () => {
      if (!dependencias.tieneToken()) {
        try { await dependencias.renovarSesion(); } catch { /* se reintenta al reconectar */ }
      }
      if (activo) socket.connect();
    })();

    return () => {
      activo = false;
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
      setEstado('desconectado');
    };
  }, [status, dependencias]);

  const suscribir = useCallback((adultoId, fn) => {
    const mapa = porAdulto.current;
    if (!mapa.has(adultoId)) {
      mapa.set(adultoId, new Set());
      if (socketRef.current?.connected) socketRef.current.emit('suscribir', { adultoId }, () => {});
    }
    mapa.get(adultoId).add(fn);
    return () => {
      const set = mapa.get(adultoId);
      if (!set) return;
      set.delete(fn);
      if (set.size === 0) {
        mapa.delete(adultoId);
        socketRef.current?.emit('desuscribir', { adultoId });
      }
    };
  }, []);

  const escucharGlobal = useCallback((fn) => {
    globales.current.add(fn);
    return () => globales.current.delete(fn);
  }, []);

  const valor = useMemo(() => ({ estado, suscribir, escucharGlobal }), [estado, suscribir, escucharGlobal]);
  return <TiempoRealContext.Provider value={valor}>{children}</TiempoRealContext.Provider>;
}

export const useTiempoReal = () => useContext(TiempoRealContext);

// Escucha los eventos de un conjunto de personas mientras el componente está montado
export function useEventosDe(adultoIds, onEvento) {
  const { suscribir } = useTiempoReal();
  const ref = useRef(onEvento);
  ref.current = onEvento;
  const clave = [...adultoIds].sort().join(',');
  useEffect(() => {
    if (!clave) return undefined;
    const bajas = clave.split(',').map((id) => suscribir(id, (e) => ref.current(e)));
    return () => bajas.forEach((b) => b());
  }, [clave, suscribir]);
}

// Escucha los eventos del propio usuario (p. ej. notifications.enviada)
export function useEventosGlobales(onEvento) {
  const { escucharGlobal } = useTiempoReal();
  const ref = useRef(onEvento);
  ref.current = onEvento;
  useEffect(() => escucharGlobal((e) => ref.current(e)), [escucharGlobal]);
}
