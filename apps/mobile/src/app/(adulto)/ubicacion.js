// Fase 6U.4: permiso de ubicación "todo el tiempo", quién consultó la ubicación
// (6U.4b) y diagnóstico de los pedidos respondidos (6U.4a).
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';
import { Stack } from 'expo-router';
import { Pantalla, Titulo } from '../../ui/components';
import { PermisoUbicacion } from '../../ubicacion/PermisoUbicacion';
import { estadoPermisoUbicacion, pedirPermisoTodoElTiempo } from '../../salud/ubicacion';
import { receptorUbicacion } from '../../ubicacion';
import { consultasDeUbicacion } from '../../ubicacion/consultas';
import { useAuth } from '@rv/client/react';
import { mensajeDeError } from '@rv/client';

export default function Ubicacion() {
  const [permiso, setPermiso] = useState(null);
  const [diario, setDiario] = useState([]);
  const [consultas, setConsultas] = useState(null);
  const [errorConsultas, setErrorConsultas] = useState(null);
  const { user } = useAuth();

  const actualizar = useCallback(async () => {
    setPermiso(await estadoPermisoUbicacion());
    setDiario(await receptorUbicacion.diario.leer());
    try {
      setConsultas(await consultasDeUbicacion(user.id));
      setErrorConsultas(null);
    } catch (err) {
      setErrorConsultas(mensajeDeError(err));
    }
  }, [user.id]);

  // Al volver de los ajustes de Android, el permiso pudo cambiar
  useEffect(() => {
    actualizar();
    const sub = AppState.addEventListener('change', (estado) => { if (estado === 'active') actualizar(); });
    return () => sub.remove();
  }, [actualizar]);

  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Mi ubicación' }} />
      <Titulo>Mi ubicación</Titulo>
      <PermisoUbicacion
        permiso={permiso}
        diario={diario}
        consultas={consultas}
        errorConsultas={errorConsultas}
        onPedirPermiso={async () => setPermiso(await pedirPermisoTodoElTiempo({ abrirAjustes: () => Linking.openSettings() }))}
        onActualizar={actualizar}
        onVaciar={async () => { await receptorUbicacion.diario.vaciar(); await actualizar(); }}
      />
    </Pantalla>
  );
}
