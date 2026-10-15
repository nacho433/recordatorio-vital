// Tarjeta de una toma o una cita, con su estado y (si corresponde) el botón de confirmar
import { StyleSheet, Text, View } from 'react-native';
import { Boton } from '../ui/components';
import { colors, font } from '../ui/theme';
import { puedeConfirmarse } from '@rv/client';

const fmtHora = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });

const ESTADOS = {
  pendiente: { texto: 'Pendiente', color: colors.texto, fondo: colors.tarjeta },
  notificado: { texto: 'Pendiente', color: colors.texto, fondo: colors.tarjeta },
  confirmado: { texto: 'Hecho ✓', color: colors.exito, fondo: colors.exitoFondo },
  omitido: { texto: 'No se confirmó', color: colors.aviso, fondo: colors.avisoFondo },
};

export function TarjetaRecordatorio({ fila, onConfirmar, onVoz, soloLectura = false }) {
  const hora = fmtHora.format(new Date(fila.programado_para));
  const base = ESTADOS[fila.estado] ?? ESTADOS.pendiente;
  // Una toma confirmada por voz lo indica (canal_confirmacion de reminder_instances)
  const estado = fila.estado === 'confirmado' && fila.canal_confirmacion === 'voz'
    ? { ...base, texto: 'Hecho ✓ (por voz)' }
    : base;
  const esToma = fila.tipo_origen === 'medicacion';
  const etiqueta = `${esToma ? 'Remedio' : 'Aviso de cita'} ${fila.titulo}, ${hora}, ${estado.texto}`;

  return (
    <View accessible={!puedeConfirmarse(fila) || soloLectura} accessibilityLabel={etiqueta} style={[styles.tarjeta, { backgroundColor: estado.fondo }]}>
      <View style={styles.fila}>
        <Text style={styles.hora}>{hora}</Text>
        <Text style={[styles.estado, { color: estado.color }]}>{estado.texto}</Text>
      </View>
      <Text style={styles.tipo}>{esToma ? 'Remedio' : 'Cita'}</Text>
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

const styles = StyleSheet.create({
  tarjeta: { borderRadius: 14, padding: 16, gap: 8, borderWidth: 1, borderColor: '#d0d7e2' },
  fila: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  hora: { fontSize: font.titulo, fontWeight: '700', color: colors.texto },
  estado: { fontSize: font.normal, fontWeight: '700' },
  tipo: { fontSize: font.chico, color: colors.textoSuave, textTransform: 'uppercase' },
  titulo: { fontSize: font.grande, color: colors.texto, fontWeight: '600' },
});
