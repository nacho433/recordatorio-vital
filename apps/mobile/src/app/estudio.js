// Sesión de estudio del piloto (Fase 8.2b): la abre quien supervisa, con el
// participante informado (consideraciones éticas, sección 9). Se llega desde
// "Tamaño y contraste" y pide el código del piloto.
import { useCallback, useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { getDb } from '../db/database';
import * as estudioRepo from '../db/estudioRepo';
import { CODIGO_PILOTO, estudio } from '../estudio';
import { construirCSV, resumen } from '../estudio/csv';
import { compartirCSV } from '../estudio/exportar';
import { AccesoPiloto, PanelEstudio } from '../estudio/PanelEstudio';
import { Mensaje, Pantalla } from '../ui/components';

export default function Estudio() {
  const [acceso, setAcceso] = useState(false);
  const [datos, setDatos] = useState({ sesion: null, resumenActual: null, cerradas: [] });
  const [porConfirmar, setPorConfirmar] = useState(null); // ids exportados a confirmar
  const [mensaje, setMensaje] = useState(null);
  const [error, setError] = useState(null);

  const cargar = useCallback(async () => {
    const db = await getDb();
    const sesion = await estudio.sesionActual();
    const todas = await estudioRepo.sesiones(db);
    const conResumen = await Promise.all(todas.map(async (s) => ({ sesion: s, resumen: resumen(await estudioRepo.eventosDe(db, s.id)) })));
    setDatos({
      sesion,
      resumenActual: sesion ? conResumen.find((c) => c.sesion.id === sesion.id)?.resumen : null,
      cerradas: conResumen.filter((c) => c.sesion.cerrada_en),
    });
  }, []);

  useEffect(() => {
    if (!acceso) return undefined;
    cargar();
    return estudio.suscribir(cargar);
  }, [acceso, cargar]);

  const accion = (fn) => async (...args) => {
    setError(null);
    setMensaje(null);
    try {
      await fn(...args);
    } catch (err) {
      setError(err.message);
    }
    await cargar();
  };

  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Sesión de estudio' }} />
      <Mensaje>{error}</Mensaje>
      {!acceso ? (
        <AccesoPiloto codigoEsperado={CODIGO_PILOTO} onAcceso={() => setAcceso(true)} />
      ) : (
        <PanelEstudio
          {...datos}
          porConfirmar={porConfirmar}
          mensaje={mensaje}
          onAbrir={accion((s) => estudio.abrir(s))}
          onCerrar={accion(() => estudio.cerrar())}
          onExportar={accion(async () => {
            const lotes = await estudioRepo.paraExportar(await getDb());
            if (!lotes.length) return;
            const fecha = new Date().toISOString().slice(0, 10);
            await compartirCSV(`estudio-${fecha}.csv`, construirCSV(lotes));
            setPorConfirmar(lotes.map((l) => l.sesion.id));
          })}
          onConfirmarExportacion={accion(async (si) => {
            if (si) {
              await estudioRepo.marcarExportadas(await getDb(), porConfirmar, new Date());
              setMensaje('Sesiones marcadas como exportadas. Ya se pueden borrar del teléfono.');
            }
            setPorConfirmar(null);
          })}
          onBorrarExportadas={accion(async () => {
            const n = await estudioRepo.borrarExportadas(await getDb());
            setMensaje(`${n} ${n === 1 ? 'sesión borrada' : 'sesiones borradas'} del teléfono.`);
          })}
        />
      )}
    </Pantalla>
  );
}
