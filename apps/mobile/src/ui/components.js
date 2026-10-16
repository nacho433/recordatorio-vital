// Componentes base accesibles (tamaño, contraste y etiquetas para lector de pantalla)
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, font, TOUCH_MIN } from './theme';

export function Pantalla({ children, scroll = true }) {
  if (!scroll) return <View style={styles.pantalla}>{children}</View>;
  return (
    <ScrollView style={{ backgroundColor: colors.fondo }} contentContainerStyle={styles.pantalla} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

export function Titulo({ children }) {
  return <Text accessibilityRole="header" style={styles.titulo}>{children}</Text>;
}

export function Parrafo({ children, suave = false }) {
  return <Text style={[styles.parrafo, suave && { color: colors.textoSuave }]}>{children}</Text>;
}

export function Boton({ titulo, onPress, variante = 'primario', deshabilitado = false, cargando = false, etiqueta, testID }) {
  const v = VARIANTES[variante];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={etiqueta || titulo}
      accessibilityState={{ disabled: deshabilitado || cargando, busy: cargando }}
      disabled={deshabilitado || cargando}
      onPress={onPress}
      style={({ pressed }) => [styles.boton, v.boton, (deshabilitado || cargando) && styles.deshabilitado, pressed && styles.presionado]}
    >
      {cargando ? <ActivityIndicator color={v.texto.color} /> : <Text style={[styles.botonTexto, v.texto]}>{titulo}</Text>}
    </Pressable>
  );
}

export function Campo({ etiqueta, error, ...props }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.etiqueta}>{etiqueta}</Text>
      <TextInput
        accessibilityLabel={etiqueta}
        placeholderTextColor={colors.textoSuave}
        style={[styles.input, error && { borderColor: colors.alerta }]}
        {...props}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

export function Mensaje({ tipo = 'error', children }) {
  if (!children) return null;
  const t = { error: [colors.alertaFondo, colors.alerta], ok: [colors.exitoFondo, colors.exito], aviso: [colors.avisoFondo, colors.aviso] }[tipo];
  return (
    <View accessibilityLiveRegion="polite" style={[styles.mensaje, { backgroundColor: t[0] }]}>
      <Text style={[styles.parrafo, { color: t[1] }]}>{children}</Text>
    </View>
  );
}

// Selector simple de una opción entre pocas (botones grandes)
export function Opciones({ etiqueta, opciones, valor, onChange }) {
  return (
    <View style={{ gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={etiqueta}>
      <Text style={styles.etiqueta}>{etiqueta}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {opciones.map((o) => (
          <Pressable
            key={o.valor}
            accessibilityRole="radio"
            accessibilityState={{ selected: valor === o.valor }}
            onPress={() => onChange(o.valor)}
            style={[styles.opcion, valor === o.valor && styles.opcionActiva]}
          >
            <Text style={[styles.opcionTexto, valor === o.valor && { color: colors.primarioTexto }]}>{o.etiqueta}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const VARIANTES = {
  primario: { boton: { backgroundColor: colors.primario }, texto: { color: colors.primarioTexto } },
  exito: { boton: { backgroundColor: colors.exito }, texto: { color: colors.primarioTexto } },
  secundario: { boton: { backgroundColor: colors.fondo, borderWidth: 2, borderColor: colors.primario }, texto: { color: colors.primario } },
  peligro: { boton: { backgroundColor: colors.fondo, borderWidth: 2, borderColor: colors.alerta }, texto: { color: colors.alerta } },
  // Botón de ayuda: relleno rojo, texto blanco (contraste 6,6:1)
  emergencia: { boton: { backgroundColor: colors.alerta, minHeight: 80 }, texto: { color: colors.primarioTexto } },
};

const styles = StyleSheet.create({
  pantalla: { flexGrow: 1, padding: 20, gap: 16, backgroundColor: colors.fondo },
  titulo: { fontSize: font.titulo, fontWeight: '700', color: colors.texto },
  parrafo: { fontSize: font.normal, color: colors.texto, lineHeight: 28 },
  boton: { minHeight: TOUCH_MIN, borderRadius: 12, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  botonTexto: { fontSize: font.grande, fontWeight: '700' },
  deshabilitado: { opacity: 0.5 },
  presionado: { opacity: 0.8 },
  etiqueta: { fontSize: font.normal, fontWeight: '600', color: colors.texto },
  input: {
    minHeight: TOUCH_MIN, borderWidth: 2, borderColor: colors.borde, borderRadius: 10,
    paddingHorizontal: 14, fontSize: font.normal, color: colors.texto, backgroundColor: colors.fondo,
  },
  error: { fontSize: font.chico, color: colors.alerta },
  mensaje: { padding: 14, borderRadius: 10 },
  opcion: {
    minHeight: TOUCH_MIN, paddingHorizontal: 18, borderRadius: 10, borderWidth: 2, borderColor: colors.primario,
    justifyContent: 'center',
  },
  opcionActiva: { backgroundColor: colors.primario },
  opcionTexto: { fontSize: font.normal, color: colors.primario, fontWeight: '600' },
});
