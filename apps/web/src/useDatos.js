// Carga de datos con estado de carga y error en lenguaje simple
import { useCallback, useEffect, useState } from 'react';
import { mensajeDeError } from '@rv/client';

export function useDatos(cargar, deps) {
  const [estado, setEstado] = useState({ datos: null, error: null, cargando: true });

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const recargar = useCallback(async () => {
    setEstado((e) => ({ ...e, cargando: true }));
    try {
      setEstado({ datos: await cargar(), error: null, cargando: false });
    } catch (err) {
      setEstado((e) => ({ ...e, error: mensajeDeError(err), cargando: false }));
    }
  }, deps);

  useEffect(() => { recargar(); }, [recargar]);
  return { ...estado, recargar };
}
