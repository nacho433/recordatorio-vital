// Fase 6U.4a (versión mínima para la prueba en el A52): estado del permiso
// "Permitir todo el tiempo", la explicación previa que exige Android antes de
// pedirlo, y el diario de diagnóstico de los últimos pedidos respondidos (sin
// coordenadas). El interruptor por acompañante, "Quién consultó tu ubicación" y
// los textos de transparencia completos llegan en el resto de la 6U.4.
import { StyleSheet, Text, View } from 'react-native';
import { Boton, Parrafo } from '../ui/components';
import { useEstilos } from '../ui/tema';

const TEXTO_PERMISO = {
  todo_el_tiempo: 'Permitido todo el tiempo. El teléfono puede responder aunque la app esté cerrada.',
  solo_en_uso: 'Solo mientras usás la app. Con la app cerrada, el teléfono no puede responder.',
  no: 'Sin permiso de ubicación.',
};

const TEXTO_RESULTADO = {
  enviada: 'Enviada',
  sin_posicion: 'Sin posición',
  error_envio: 'No se pudo enviar',
};

function hora(iso) {
  const d = new Date(iso);
  return `${d.toLocaleDateString('es-AR')} ${d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
}

function segundos(ms) {
  return `${(ms / 1000).toFixed(1)} s`;
}

export function EntradaDiario({ entrada }) {
  const styles = useEstilos(crearEstilos);
  const detalle = [
    entrada.motivo === 'caida' ? 'caída' : 'pedido',
    entrada.via,
    entrada.fuente === 'ultima_conocida' ? 'última conocida' : entrada.fuente,
    `posición ${segundos(entrada.ms_posicion)}`,
    `total ${segundos(entrada.ms_total)}`,
    entrada.error,
  ].filter(Boolean).join(' · ');
  return (
    <View style={styles.entrada}>
      <Text style={styles.entradaTitulo}>{`${hora(entrada.en)} — ${TEXTO_RESULTADO[entrada.resultado] ?? entrada.resultado}`}</Text>
      <Text style={styles.entradaDetalle}>{`${detalle} · #${entrada.pedido}`}</Text>
    </View>
  );
}

export function PermisoUbicacion({ permiso, diario = [], onPedirPermiso, onActualizar, onVaciar }) {
  const styles = useEstilos(crearEstilos);
  return (
    <View style={styles.contenedor}>
      <View style={styles.tarjeta}>
        <Parrafo>
          Si le das permiso a un acompañante, puede pedir dónde está tu teléfono. También se comparte si se detecta una caída.
          El teléfono busca la ubicación solo en ese momento: no te sigue todo el tiempo. Siempre te avisamos quién la consultó.
        </Parrafo>
        <Parrafo>
          Para que funcione con la app cerrada, Android pide elegir «Permitir todo el tiempo» en los ajustes de ubicación de la app.
        </Parrafo>
        <Text style={styles.estado}>{TEXTO_PERMISO[permiso] ?? 'Revisando el permiso…'}</Text>
        {permiso !== 'todo_el_tiempo' ? (
          <Boton titulo="Permitir todo el tiempo" onPress={onPedirPermiso} />
        ) : null}
      </View>

      <View style={styles.tarjeta}>
        <Text style={styles.subtitulo}>Últimos pedidos respondidos</Text>
        {diario.length === 0 ? <Parrafo suave>Todavía no llegó ningún pedido.</Parrafo> : null}
        {diario.map((e, i) => <EntradaDiario key={`${e.en}-${i}`} entrada={e} />)}
        <Boton titulo="Actualizar" variante="secundario" onPress={onActualizar} />
        {diario.length > 0 ? <Boton titulo="Borrar el diario" variante="secundario" onPress={onVaciar} /> : null}
      </View>
    </View>
  );
}

const crearEstilos = ({ colors, font, bordeAncho }) => StyleSheet.create({
  contenedor: { gap: 16 },
  tarjeta: { borderRadius: 14, padding: 16, gap: 10, backgroundColor: colors.tarjeta, borderWidth: bordeAncho - 1, borderColor: colors.bordeTarjeta },
  estado: { fontSize: font.normal, fontWeight: '700', color: colors.texto },
  subtitulo: { fontSize: font.grande, fontWeight: '700', color: colors.texto },
  entrada: { gap: 2, paddingVertical: 6 },
  entradaTitulo: { fontSize: font.normal, fontWeight: '600', color: colors.texto },
  entradaDetalle: { fontSize: font.chico, color: colors.textoSuave },
});
