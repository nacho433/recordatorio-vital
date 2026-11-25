// Aviso de resultado (Fase 5b, V.1, docs/fase-5b-agenda-por-voz.md).
//
// Un popup centrado que confirma si algo se guardó: verde con ✓ y "Guardado
// correctamente", o rojo con ✗ y "Hubo un error", con el detalle debajo
// ("Remedio agendado", "Sin conexión…"). Aparece y se va solo, sin tocarlo:
// 1,5 s el de éxito y 2 s el de error, que tiene más para leer. No depende
// solo del color: siempre lleva el ícono y el texto, y lo anuncia el lector
// de pantalla.
//
// Vive en el layout raíz (AvisoProvider) para sobrevivir a la navegación:
// "guardar → volver a Hoy" sigue mostrando el aviso. Va en un Modal (una
// ventana propia), porque una capa común quedaba debajo de la pantalla nativa
// durante la transición de vuelta a "Hoy" (prueba en el A52, 2026-11-25).
// Mientras se ve frena los toques: así no se toca sin querer lo que tapa.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Modal, StyleSheet, Text, View } from 'react-native';
import { useEstilos } from './tema';

export const DURACION_AVISO_MS = Object.freeze({ exito: 1500, error: 2000 });
export const TITULO_AVISO = Object.freeze({ exito: 'Guardado correctamente', error: 'Hubo un error' });
const ICONO = Object.freeze({ exito: '✓', error: '✗' });
const ENTRA_MS = 150;
const SALE_MS = 250;

// Sin proveedor (tests de un componente suelto), mostrar no hace nada
const AvisoContext = createContext({ mostrar: () => {} });

export const useAviso = () => useContext(AvisoContext);

// Texto corto del detalle rojo según la falla: sin red se dice así, en simple
export function textoDeFalla(err) {
  return err?.isNetwork ? 'Sin conexión. Probá de nuevo más tarde' : 'No se pudo agendar';
}

export function AvisoProvider({ children }) {
  const [aviso, setAviso] = useState(null);
  const temporizador = useRef(null);
  const siguienteId = useRef(0);

  const mostrar = useCallback(({ tipo = 'exito', texto }) => {
    clearTimeout(temporizador.current);
    siguienteId.current += 1;
    setAviso({ id: siguienteId.current, tipo, texto });
    try {
      AccessibilityInfo.announceForAccessibility?.(`${TITULO_AVISO[tipo] ?? TITULO_AVISO.exito}. ${texto}`);
    } catch {
      // sin lector de pantalla: el aviso igual se ve
    }
    temporizador.current = setTimeout(() => setAviso(null), DURACION_AVISO_MS[tipo] ?? DURACION_AVISO_MS.exito);
  }, []);

  useEffect(() => () => clearTimeout(temporizador.current), []);
  const valor = useMemo(() => ({ mostrar }), [mostrar]);

  return (
    <AvisoContext.Provider value={valor}>
      <View style={estilosFijos.contenedor}>
        {children}
        {aviso ? <AvisoResultado key={aviso.id} tipo={aviso.tipo} texto={aviso.texto} /> : null}
      </View>
    </AvisoContext.Provider>
  );
}

export function AvisoResultado({ tipo = 'exito', texto }) {
  const s = useEstilos(crearEstilos);
  const visible = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const total = DURACION_AVISO_MS[tipo] ?? DURACION_AVISO_MS.exito;
    const animacion = Animated.sequence([
      Animated.timing(visible, { toValue: 1, duration: ENTRA_MS, useNativeDriver: true }),
      Animated.delay(Math.max(0, total - ENTRA_MS - SALE_MS - 50)),
      Animated.timing(visible, { toValue: 0, duration: SALE_MS, useNativeDriver: true }),
    ]);
    animacion.start();
    return () => animacion.stop();
  }, [visible, tipo]);
  const error = tipo === 'error';
  const titulo = TITULO_AVISO[tipo] ?? TITULO_AVISO.exito;
  const escala = visible.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] });
  return (
    <Modal transparent visible animationType="none" onRequestClose={() => {}}>
      <View style={estilosFijos.centro}>
        <Animated.View
          testID={`aviso-${tipo}`}
          accessibilityRole="alert"
          accessibilityLiveRegion={error ? 'assertive' : 'polite'}
          accessibilityLabel={`${titulo}. ${texto}`}
          style={[s.tarjeta, error ? s.error : s.exito, { opacity: visible, transform: [{ scale: escala }] }]}
        >
          <Text style={s.icono} importantForAccessibility="no" accessibilityElementsHidden>{ICONO[tipo] ?? ICONO.exito}</Text>
          <Text style={s.titulo}>{titulo}</Text>
          {texto ? <Text style={s.texto}>{texto}</Text> : null}
        </Animated.View>
      </View>
    </Modal>
  );
}

const estilosFijos = StyleSheet.create({
  contenedor: { flex: 1 },
  centro: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
});

// Colores ya validados por par (src/ui/__tests__/contraste.test.js):
// primarioTexto sobre exito y sobre alerta, en los dos contrastes
const crearEstilos = ({ colors, font, espacio, interlineado }) => StyleSheet.create({
  tarjeta: {
    alignItems: 'center', gap: espacio / 2, maxWidth: 420, width: '100%',
    paddingVertical: espacio * 1.5, paddingHorizontal: espacio, borderRadius: 20,
    elevation: 12, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 4 },
  },
  exito: { backgroundColor: colors.exito },
  error: { backgroundColor: colors.alerta },
  icono: { color: colors.primarioTexto, fontSize: font.titulo * 2.5, lineHeight: font.titulo * 3, fontWeight: 'bold' },
  titulo: { color: colors.primarioTexto, fontSize: font.titulo, lineHeight: interlineado * 1.5, fontWeight: 'bold', textAlign: 'center' },
  texto: { color: colors.primarioTexto, fontSize: font.grande, lineHeight: interlineado * 1.2, textAlign: 'center' },
});
