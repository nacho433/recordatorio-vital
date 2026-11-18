// Fase 6U.4a: permiso de ubicación "todo el tiempo" y diagnóstico de los pedidos
// respondidos (versión mínima para la prueba de confiabilidad en el A52).
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';
import { Stack } from 'expo-router';
import { Pantalla, Titulo } from '../../ui/components';
import { PermisoUbicacion } from '../../ubicacion/PermisoUbicacion';
import { estadoPermisoUbicacion, pedirPermisoTodoElTiempo } from '../../salud/ubicacion';
import { receptorUbicacion } from '../../ubicacion';

export default function Ubicacion() {
  const [permiso, setPermiso] = useState(null);
  const [diario, setDiario] = useState([]);

  const actualizar = useCallback(async () => {
    setPermiso(await estadoPermisoUbicacion());
    setDiario(await receptorUbicacion.diario.leer());
  }, []);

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
        onPedirPermiso={async () => setPermiso(await pedirPermisoTodoElTiempo({ abrirAjustes: () => Linking.openSettings() }))}
        onActualizar={actualizar}
        onVaciar={async () => { await receptorUbicacion.diario.vaciar(); await actualizar(); }}
      />
    </Pantalla>
  );
}
