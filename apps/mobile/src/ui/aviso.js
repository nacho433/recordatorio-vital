// Aviso de resultado (Fase 5b, V.1, docs/fase-5b-agenda-por-voz.md).
//
// Una banda en el centro de la pantalla que confirma si algo se guardó (verde,
// con ✓) o no (rojo, con ✗). Aparece y se va sola, sin tocarla: 1,5 s el de
// éxito y 2 s el de error, que tiene más para leer. No depende solo del color:
// siempre lleva el ícono y el texto, y lo anuncia el lector de pantalla.
//
// Vive en el layout raíz (AvisoProvider) para sobrevivir a la navegación:
// "guardar → volver a Hoy" sigue mostrando el aviso. No intercepta toques.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, Text, View } from 'react-native';
import { useEstilos } from './tema';

export const DURACION_AVISO_MS = Object.freeze({ exito: 1500, error: 2000 });
const ICONO = Object.freeze({ exito: '✓', error: '✗' });

// Sin proveedor (tests de un componente suelto), mostrar no hace nada
const AvisoContext = createContext({ mostrar: () => {} });

export const useAviso = () => useContext(AvisoContext);

// Texto corto del aviso rojo según la falla: sin red se dice así, en simple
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
      AccessibilityInfo.announceForAccessibility?.(texto);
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
  const opacidad = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animacion = Animated.timing(opacidad, { toValue: 1, duration: 150, useNativeDriver: true });
    animacion.start();
    return () => animacion.stop();
  }, [opacidad]);
  const error = tipo === 'error';
  return (
    <View style={estilosFijos.capa} pointerEvents="none">
      <Animated.View
        testID={`aviso-${tipo}`}
        accessibilityRole="alert"
        accessibilityLiveRegion={error ? 'assertive' : 'polite'}
        accessibilityLabel={texto}
        style={[s.banda, error ? s.error : s.exito, { opacity: opacidad }]}
      >
        <Text style={s.icono} importantForAccessibility="no" accessibilityElementsHidden>{ICONO[tipo] ?? ICONO.exito}</Text>
        <Text style={s.texto}>{texto}</Text>
      </Animated.View>
    </View>
  );
}

const estilosFijos = StyleSheet.create({
  contenedor: { flex: 1 },
  capa: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
});

// Colores ya validados por par (src/ui/__tests__/contraste.test.js):
// primarioTexto sobre exito y sobre alerta, en los dos contrastes
const crearEstilos = ({ colors, font, espacio, interlineado }) => StyleSheet.create({
  banda: {
    alignItems: 'center', gap: espacio / 2, maxWidth: 420, width: '100%',
    paddingVertical: espacio * 1.5, paddingHorizontal: espacio, borderRadius: 20,
    elevation: 8, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 4 },
  },
  exito: { backgroundColor: colors.exito },
  error: { backgroundColor: colors.alerta },
  icono: { color: colors.primarioTexto, fontSize: font.titulo * 2, lineHeight: font.titulo * 2.4, fontWeight: 'bold' },
  texto: { color: colors.primarioTexto, fontSize: font.grande, lineHeight: interlineado * 1.2, fontWeight: 'bold', textAlign: 'center' },
});
