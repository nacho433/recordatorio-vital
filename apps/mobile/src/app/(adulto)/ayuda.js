// Pantalla del botón "Necesito ayuda": conecta el pedido con el motor de sync,
// la ubicación opcional y la llamada telefónica (que no necesita datos).
import { useCallback } from 'react';
import { Linking } from 'react-native';
import { Redirect, router, Stack } from 'expo-router';
import { motor } from '../../sync';
import { PedidoDeAyuda } from '../../salud/PedidoDeAyuda';
import { BOTON_AYUDA_DISPONIBLE } from '../../salud/plataforma';
import { ubicacionActual } from '../../salud/ubicacion';

export function llamar(telefono) {
  return Linking.openURL(`tel:${telefono.replace(/[^\d+]/g, '')}`).catch(() => {});
}

export default function Ayuda() {
  const cerrar = useCallback(() => (router.canGoBack() ? router.back() : router.replace('/hoy')), []);
  if (!BOTON_AYUDA_DISPONIBLE) return <Redirect href="/hoy" />;
  return (
    <>
      <Stack.Screen options={{ title: 'Pedir ayuda' }} />
      <PedidoDeAyuda
        pedirAyuda={(datos) => motor.pedirAyuda(datos)}
        obtenerUbicacion={() => ubicacionActual()}
        acompanantes={() => motor.acompanantes()}
        llamar={llamar}
        onSinQuerer={() => motor.registrarToqueAccidental()}
        onCerrar={cerrar}
      />
    </>
  );
}
