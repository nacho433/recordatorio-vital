// Tarjeta de una toma o una cita, con su estado y (si corresponde) el botón de confirmar
import { StyleSheet, Text, View } from 'react-native';
import { Boton } from '../ui/components';
import { useEstilos } from '../ui/tema';
import { puedeConfirmarse } from '@rv/client';

const fmtHora = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });

// Texto de cada estado; los colores salen del tema del nivel de accesibilidad
const ESTADOS = {
  pendiente: { texto: 'Pendiente', tono: 'neutro' },
  notificado: { texto: 'Pendiente', tono: 'neutro' },
  confirmado: { texto: 'Hecho ✓', tono: 'exito' },
  omitido: { texto: 'No se confirmó', tono: 'aviso' },
};

// Control de presión (6R.6b): el estado distingue la medición con registro
// (automatico) del autorreporte "con otro equipo" (toque o voz, sin registro)
function estadoDeControl(fila) {
  if (fila.estado === 'confirmado') {
    return fila.canal_confirmacion === 'automatico'
      ? { texto: 'Hecho ✓', tono: 'exito' }
      : { texto: 'Hecho ✓ (otro equipo)', tono: 'exito' };
  }
  if (fila.estado === 'omitido') return { texto: 'No se midió', tono: 'aviso' };
  return ESTADOS.pendiente;
}

const TIPOS = { medicacion: 'Remedio', medicion_presion: 'Presión' };
const ETIQUETAS = { medicacion: 'Remedio', medicion_presion: 'Control de presión' };

export function TarjetaRecordatorio({ fila, onConfirmar, onVoz, onGuia, soloLectura = false }) {
  const styles = useEstilos(crearEstilos);
  const hora = fmtHora.format(new Date(fila.programado_para));
  const esControl = fila.tipo_origen === 'medicion_presion';
  const base = ESTADOS[fila.estado] ?? ESTADOS.pendiente;
  // Una toma confirmada por voz lo indica (canal_confirmacion de reminder_instances)
  const estado = esControl
    ? estadoDeControl(fila)
    : (fila.estado === 'confirmado' && fila.canal_confirmacion === 'voz' ? { ...base, texto: 'Hecho ✓ (por voz)' } : base);
  const guia = !soloLectura && esControl && onGuia && fila.estado !== 'confirmado';
  const etiqueta = `${ETIQUETAS[fila.tipo_origen] ?? 'Aviso de cita'} ${fila.titulo}, ${hora}, ${estado.texto}`;

  return (
    <View accessible={(!puedeConfirmarse(fila) && !guia) || soloLectura} accessibilityLabel={etiqueta} style={[styles.tarjeta, styles.tonos[estado.tono].tarjeta]}>
      <View style={styles.fila}>
        <Text style={styles.hora}>{hora}</Text>
        <Text style={[styles.estado, styles.tonos[estado.tono].texto]}>{estado.texto}</Text>
      </View>
      <Text style={styles.tipo}>{TIPOS[fila.tipo_origen] ?? 'Cita'}</Text>
      <Text style={styles.titulo}>{fila.titulo}</Text>
      {!soloLectura && puedeConfirmarse(fila) ? (
        <Boton
          testID={`confirmar-${fila.id}`}
          titulo={fila.estado === 'omitido' ? 'La tomé igual' : 'Ya la tomé'}
          etiqueta={`Confirmar que tomé ${fila.titulo}`}
          variante="exito"
          onPress={() => onConfirmar(fila)}
        />
      ) : null}
      {guia ? (
        <Boton
          testID={`guia-${fila.id}`}
          titulo="Cómo prepararme"
          etiqueta="Ver cómo prepararme para tomarme la presión"
          onPress={() => onGuia(fila)}
        />
      ) : null}
      {!soloLectura && onVoz && puedeConfirmarse(fila) ? (
        <Boton
          titulo="Responder con la voz"
          etiqueta={`Responder con la voz si tomé ${fila.titulo}`}
          variante="secundario"
          onPress={() => onVoz(fila)}
        />
      ) : null}
    </View>
  );
}

function crearEstilos({ colors, font, espacio, bordeAncho }) {
  const tono = (fondo, texto) => ({ tarjeta: { backgroundColor: fondo }, texto: { color: texto } });
  return {
    ...StyleSheet.create({
      tarjeta: { borderRadius: 14, padding: 16, gap: espacio / 2, borderWidth: bordeAncho - 1, borderColor: colors.bordeTarjeta },
      // flexWrap: con letra muy grande, la hora y el estado pasan a otra línea (no se cortan ni se reordenan)
      fila: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
      hora: { fontSize: font.titulo, fontWeight: '700', color: colors.texto },
      estado: { fontSize: font.normal, fontWeight: '700' },
      tipo: { fontSize: font.chico, color: colors.textoSuave, textTransform: 'uppercase' },
      titulo: { fontSize: font.grande, color: colors.texto, fontWeight: '600' },
    }),
    tonos: {
      neutro: tono(colors.tarjeta, colors.texto),
      exito: tono(colors.exitoFondo, colors.exito),
      aviso: tono(colors.avisoFondo, colors.aviso),
    },
  };
}
