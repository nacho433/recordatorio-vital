// Pantalla del botón "Necesito ayuda": conecta el pedido con el motor de sync,
// la ubicación opcional y la llamada telefónica (que no necesita datos).
import { useCallback, useEffect } from 'react';
import { Linking } from 'react-native';
import { Redirect, router, Stack } from 'expo-router';
import { motor } from '../../sync';
import { PedidoDeAyuda } from '../../salud/PedidoDeAyuda';
import { BOTON_AYUDA_DISPONIBLE } from '../../salud/plataforma';
import { ubicacionActual } from '../../salud/ubicacion';
import { estudio } from '../../estudio';
import { receptorUbicacion } from '../../ubicacion';

export function llamar(telefono) {
  return Linking.openURL(`tel:${telefono.replace(/[^\d+]/g, '')}`).catch(() => {});
}

export default function Ayuda() {
  const cerrar = useCallback(() => (router.canGoBack() ? router.back() : router.replace('/hoy')), []);

  // Instrumentación del piloto (8.2b): al abrir empiezan "pedir" y "cancelar";
  // termina la que la persona elige. Si se cierra sola (10 s) o se vuelve atrás,
  // la cancelación no se completó (exito 0).
  useEffect(() => {
    estudio.iniciarTarea('pedir_ayuda');
    estudio.iniciarTarea('cancelar_ayuda');
    return () => {
      estudio.descartarTarea('pedir_ayuda');
      estudio.terminarTarea('cancelar_ayuda', 0);
    };
  }, []);

  if (!BOTON_AYUDA_DISPONIBLE) return <Redirect href="/hoy" />;
  return (
    <>
      <Stack.Screen options={{ title: 'Pedir ayuda' }} />
      <PedidoDeAyuda
        pedirAyuda={async (datos) => {
          estudio.terminarTarea('pedir_ayuda', 1);
          estudio.descartarTarea('cancelar_ayuda');
          const r = await motor.pedirAyuda(datos);
          // U8 (6U.4b): salió sin ubicación → health pidió la del teléfono. Se
          // reintenta ya, en primer plano (hasta ~20 s), sin demorar la pantalla
          // ni el aviso; si no se logra, queda el push en segundo plano.
          if (r.pedidoUbicacionId) {
            receptorUbicacion.responderEnPrimerPlano({ pedidoId: r.pedidoUbicacionId, motivo: 'caida' }).catch(() => {});
          }
          return r;
        }}
        obtenerUbicacion={() => ubicacionActual()}
        acompanantes={() => motor.acompanantes()}
        llamar={llamar}
        onSinQuerer={() => {
          motor.registrarToqueAccidental();
          estudio.toqueAccidental();
          estudio.terminarTarea('cancelar_ayuda', 1);
          estudio.descartarTarea('pedir_ayuda');
        }}
        onCerrar={cerrar}
      />
    </>
  );
}
