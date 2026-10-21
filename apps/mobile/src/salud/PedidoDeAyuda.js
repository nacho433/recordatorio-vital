// Pedido de ayuda con confirmación por segundo toque (docs/fase-6-salud.md).
// Se eligió un segundo toque y no "mantener presionado": le cuesta menos a una
// persona con temblor o poca fuerza en las manos. Si no confirma, se cancela
// sola a los 10 s (toque accidental).
//
// Todo lo externo llega por props (motor, ubicación, llamada), así se prueba
// sin teléfono.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Boton, Mensaje, Pantalla, Parrafo, Titulo } from '../ui/components';
import { useEstilos, useTema } from '../ui/tema';

export const CANCELA_SOLA_MS = 10000;

export function PedidoDeAyuda({ pedirAyuda, obtenerUbicacion, acompanantes, llamar, onCerrar, onSinQuerer, cancelaSolaMs = CANCELA_SOLA_MS }) {
  const styles = useEstilos(crearEstilos);
  const { colors } = useTema();
  const [paso, setPaso] = useState('confirmar'); // confirmar | enviando | avisado | sin_aviso
  const [lista, setLista] = useState([]);
  const [segundos, setSegundos] = useState(Math.round(cancelaSolaMs / 1000));
  const confirmado = useRef(false);

  // Cuenta regresiva: sin confirmación, se cierra sin pedir ayuda
  useEffect(() => {
    if (paso !== 'confirmar') return undefined;
    const fin = setTimeout(() => { if (!confirmado.current) onCerrar(); }, cancelaSolaMs);
    const tic = setInterval(() => setSegundos((s) => Math.max(0, s - 1)), 1000);
    return () => { clearTimeout(fin); clearInterval(tic); };
  }, [paso, cancelaSolaMs, onCerrar]);

  async function confirmar() {
    if (confirmado.current) return; // un doble toque no manda dos pedidos
    confirmado.current = true;
    setPaso('enviando');
    let enviada = false;
    try {
      const ubicacion = await obtenerUbicacion();
      ({ enviada } = await pedirAyuda({ ubicacion: ubicacion ?? undefined }));
    } catch {
      enviada = false;
    }
    setLista(await acompanantes().catch(() => []));
    setPaso(enviada ? 'avisado' : 'sin_aviso');
  }

  if (paso === 'confirmar') {
    return (
      <Pantalla>
        <Titulo>¿Pedir ayuda?</Titulo>
        <Parrafo>Vamos a avisar a tus acompañantes que necesitás ayuda.</Parrafo>
        <Boton titulo="Sí, pedir ayuda" variante="emergencia" onPress={confirmar} />
        <Boton titulo="No, fue sin querer" variante="secundario" onPress={() => { onSinQuerer?.(); onCerrar(); }} />
        <Parrafo suave>Si no elegís nada, se cancela solo en {segundos} segundos.</Parrafo>
      </Pantalla>
    );
  }

  if (paso === 'enviando') {
    return (
      <Pantalla>
        <Titulo>Avisando a tus acompañantes…</Titulo>
        <ActivityIndicator size="large" color={colors.primario} accessibilityLabel="Enviando" />
      </Pantalla>
    );
  }

  const avisado = paso === 'avisado';
  return (
    <Pantalla>
      {avisado ? (
        <Mensaje tipo="ok">Listo. Avisamos a tus acompañantes que necesitás ayuda.</Mensaje>
      ) : (
        <Mensaje tipo="aviso">
          No pudimos avisar por internet. Lo vamos a seguir intentando solo. Mientras tanto, llamá a tu acompañante.
        </Mensaje>
      )}
      <View style={styles.llamadas}>
        {lista.map((a) => (
          <Boton
            key={a.telefono}
            titulo={`Llamar a ${a.nombre}`}
            variante={avisado ? 'secundario' : 'emergencia'}
            onPress={() => llamar(a.telefono)}
          />
        ))}
        {lista.length === 0 ? (
          <Parrafo>No tenemos el teléfono de tus acompañantes. Pediles que lo agreguen en su perfil.</Parrafo>
        ) : null}
      </View>
      <Boton titulo="Volver" variante="secundario" onPress={onCerrar} />
    </Pantalla>
  );
}

const crearEstilos = ({ espacio }) => StyleSheet.create({
  llamadas: { gap: espacio - 4 },
});
