// Componentes base accesibles (tamaño, contraste y etiquetas para lector de pantalla).
// Fase 8.1: los estilos salen del tema del nivel de accesibilidad (useEstilos):
// cambian tamaños, contraste y espacios, nunca la estructura (regla 7.6).
import { createContext, useContext, useEffect, useRef } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useEstilos, useTema } from './tema';
import { useMargenInferior } from './margenes';

// Fase 8.2a: telemetría del motor de accesibilidad. Un doble toque sobre el
// mismo botón (dos en menos de 600 ms) se cuenta como toque accidental. Solo se
// cuenta: el botón hace lo mismo que siempre. Sin proveedor, no se cuenta nada.
export const ToquesContext = createContext(null);
const DOBLE_TOQUE_MS = 600;

const RELLENO_PANTALLA = 20;

// Con el teclado abierto, lleva el campo enfocado a la vista (edge-to-edge: Android
// no desplaza solo). Si la medición falla, la persona igual puede desplazarse.
function llevarCampoALaVista(scroll, espacio) {
  try {
    const campo = TextInput.State.currentlyFocusedInput();
    const interior = scroll?.getInnerViewRef?.();
    if (!campo || !interior) return;
    campo.measureLayout(interior, (_x, y) => scroll.scrollTo({ y: Math.max(0, y - espacio), animated: true }), () => {});
  } catch {
    // sin campo enfocado o sin medición: no se desplaza
  }
}

export function Pantalla({ children, scroll = true }) {
  const s = useEstilos(crearEstilos);
  const { espacio } = useTema();
  const { margen, teclado } = useMargenInferior(RELLENO_PANTALLA);
  const ref = useRef(null);
  useEffect(() => {
    if (!scroll || teclado <= 0) return undefined;
    // Un cuadro después, cuando el margen del teclado ya está aplicado
    const id = requestAnimationFrame(() => llevarCampoALaVista(ref.current, espacio));
    return () => cancelAnimationFrame(id);
  }, [scroll, teclado, espacio]);
  if (!scroll) return <View style={[s.pantalla, { paddingBottom: margen }]}>{children}</View>;
  return (
    <ScrollView ref={ref} style={s.fondo} contentContainerStyle={[s.pantalla, { paddingBottom: margen }]} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

export function Titulo({ children }) {
  const s = useEstilos(crearEstilos);
  return <Text accessibilityRole="header" style={s.titulo}>{children}</Text>;
}

export function Parrafo({ children, suave = false }) {
  const s = useEstilos(crearEstilos);
  return <Text style={[s.parrafo, suave && s.suave]}>{children}</Text>;
}

export function Boton({ titulo, onPress, variante = 'primario', deshabilitado = false, cargando = false, etiqueta, testID }) {
  const s = useEstilos(crearEstilos);
  const v = s.variantes[variante];
  const toques = useContext(ToquesContext);
  const ultimo = useRef(0);
  const alPresionar = (...args) => {
    const t = Date.now();
    if (t - ultimo.current < DOBLE_TOQUE_MS) toques?.toqueRepetido();
    ultimo.current = t;
    return onPress?.(...args);
  };
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={etiqueta || titulo}
      accessibilityState={{ disabled: deshabilitado || cargando, busy: cargando }}
      disabled={deshabilitado || cargando}
      onPress={alPresionar}
      style={({ pressed }) => [s.boton, v.boton, (deshabilitado || cargando) && s.deshabilitado, pressed && s.presionado]}
    >
      {cargando ? <ActivityIndicator color={v.texto.color} /> : <Text style={[s.botonTexto, v.texto]}>{titulo}</Text>}
    </Pressable>
  );
}

export function Campo({ etiqueta, error, ...props }) {
  const s = useEstilos(crearEstilos);
  const { colors } = useTema();
  return (
    <View style={s.campo}>
      <Text style={s.etiqueta}>{etiqueta}</Text>
      <TextInput
        accessibilityLabel={etiqueta}
        placeholderTextColor={colors.textoSuave}
        style={[s.input, error && s.inputError]}
        {...props}
      />
      {error ? <Text style={s.error}>{error}</Text> : null}
    </View>
  );
}

// Hora ('HH:MM') o fecha ('AAAA-MM-DD') con el selector nativo de Android en
// RUEDAS, como el de la alarma del teléfono (pedido de Ignacio en la línea base del
// A52, 2026-11-23): no se tipea, así que no hay formatos inválidos. Fuera de
// Android (fuera del alcance del piloto) queda el campo de texto de antes.
const dosDigitos = (n) => String(n).padStart(2, '0');
export const textoFecha = (v) => (v ? v.split('-').reverse().join('/') : '');

function aFecha(modo, valor) {
  const d = new Date();
  if (modo === 'time' && /^\d{1,2}:\d{2}$/.test(valor ?? '')) {
    const [h, m] = valor.split(':').map(Number);
    d.setHours(h, m, 0, 0);
  } else if (modo === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(valor ?? '')) {
    const [a, me, di] = valor.split('-').map(Number);
    d.setFullYear(a, me - 1, di);
  }
  return d;
}

function deFecha(modo, d) {
  return modo === 'time'
    ? `${dosDigitos(d.getHours())}:${dosDigitos(d.getMinutes())}`
    : `${d.getFullYear()}-${dosDigitos(d.getMonth() + 1)}-${dosDigitos(d.getDate())}`;
}

export function CampoFechaHora({ etiqueta, valor, onChange, modo = 'time', error, placeholder }) {
  const s = useEstilos(crearEstilos);
  const { colors } = useTema();
  if (Platform.OS !== 'android') {
    return <Campo etiqueta={etiqueta} value={valor} onChangeText={onChange} placeholder={placeholder} error={error} keyboardType="numbers-and-punctuation" />;
  }
  const visible = modo === 'time' ? valor : textoFecha(valor);
  const vacio = modo === 'time' ? 'Tocá para elegir la hora' : 'Tocá para elegir la fecha';
  function abrir() {
    DateTimePickerAndroid.open({
      value: aFecha(modo, valor),
      mode: modo,
      display: 'spinner',
      is24Hour: true,
      ...(modo === 'date' && { minimumDate: new Date() }),
      onChange: (evento, fecha) => {
        if (evento?.type === 'set' && fecha) onChange(deFecha(modo, fecha));
      },
    });
  }
  return (
    <View style={s.campo}>
      <Text style={s.etiqueta}>{etiqueta}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${etiqueta}: ${visible || 'sin elegir'}. Tocá para cambiarla`}
        onPress={abrir}
        style={[s.input, s.selector, error && s.inputError]}
      >
        <Text style={[s.valorSelector, !visible && { color: colors.textoSuave }]}>{visible || vacio}</Text>
      </Pressable>
      {error ? <Text style={s.error}>{error}</Text> : null}
    </View>
  );
}

export function Mensaje({ tipo = 'error', children }) {
  const s = useEstilos(crearEstilos);
  if (!children) return null;
  const t = s.mensajes[tipo];
  return (
    <View accessibilityLiveRegion="polite" style={[s.mensaje, t.caja]}>
      <Text style={[s.parrafo, t.texto]}>{children}</Text>
    </View>
  );
}

// Selector simple de una opción entre pocas (botones grandes)
export function Opciones({ etiqueta, opciones, valor, onChange }) {
  const s = useEstilos(crearEstilos);
  return (
    <View style={s.opciones} accessibilityRole="radiogroup" accessibilityLabel={etiqueta}>
      <Text style={s.etiqueta}>{etiqueta}</Text>
      <View style={s.filaOpciones}>
        {opciones.map((o) => (
          <Pressable
            key={o.valor}
            accessibilityRole="radio"
            accessibilityState={{ selected: valor === o.valor }}
            onPress={() => onChange(o.valor)}
            style={[s.opcion, valor === o.valor && s.opcionActiva]}
          >
            <Text style={[s.opcionTexto, valor === o.valor && s.opcionTextoActivo]}>{o.etiqueta}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// Estilos por tema: misma forma en todos los niveles, distintos valores
function crearEstilos({ colors, font, interlineado, TOUCH_MIN, espacio, bordeAncho }) {
  const caja = (fondo, texto) => ({ caja: { backgroundColor: fondo }, texto: { color: texto } });
  return {
    ...StyleSheet.create({
      fondo: { backgroundColor: colors.fondo },
      pantalla: { flexGrow: 1, padding: 20, gap: espacio, backgroundColor: colors.fondo },
      titulo: { fontSize: font.titulo, fontWeight: '700', color: colors.texto },
      parrafo: { fontSize: font.normal, color: colors.texto, lineHeight: interlineado },
      suave: { color: colors.textoSuave },
      boton: { minHeight: TOUCH_MIN, borderRadius: 12, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
      botonTexto: { fontSize: font.grande, fontWeight: '700' },
      deshabilitado: { opacity: 0.5 },
      presionado: { opacity: 0.8 },
      campo: { gap: 6 },
      etiqueta: { fontSize: font.normal, fontWeight: '600', color: colors.texto },
      input: {
        minHeight: TOUCH_MIN, borderWidth: bordeAncho, borderColor: colors.borde, borderRadius: 10,
        paddingHorizontal: 14, fontSize: font.normal, color: colors.texto, backgroundColor: colors.fondo,
      },
      inputError: { borderColor: colors.alerta },
      selector: { justifyContent: 'center', paddingVertical: 10 },
      valorSelector: { fontSize: font.normal, color: colors.texto },
      error: { fontSize: font.chico, color: colors.alerta },
      mensaje: { padding: 14, borderRadius: 10 },
      opciones: { gap: 8 },
      filaOpciones: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
      opcion: {
        minHeight: TOUCH_MIN, paddingHorizontal: 18, borderRadius: 10, borderWidth: bordeAncho, borderColor: colors.primario,
        justifyContent: 'center',
      },
      opcionActiva: { backgroundColor: colors.primario },
      opcionTexto: { fontSize: font.normal, color: colors.primario, fontWeight: '600' },
      opcionTextoActivo: { color: colors.primarioTexto },
    }),
    variantes: {
      primario: { boton: { backgroundColor: colors.primario }, texto: { color: colors.primarioTexto } },
      exito: { boton: { backgroundColor: colors.exito }, texto: { color: colors.primarioTexto } },
      secundario: { boton: { backgroundColor: colors.fondo, borderWidth: bordeAncho, borderColor: colors.primario }, texto: { color: colors.primario } },
      peligro: { boton: { backgroundColor: colors.fondo, borderWidth: bordeAncho, borderColor: colors.alerta }, texto: { color: colors.alerta } },
      // Botón de ayuda: relleno rojo, texto blanco (≥ 6,5:1; ≥ 9,7:1 en alto contraste)
      emergencia: { boton: { backgroundColor: colors.alerta, minHeight: TOUCH_MIN + 24 }, texto: { color: colors.primarioTexto } },
    },
    mensajes: {
      error: caja(colors.alertaFondo, colors.alerta),
      ok: caja(colors.exitoFondo, colors.exito),
      aviso: caja(colors.avisoFondo, colors.aviso),
    },
  };
}
