// Fase 6U.4: "Mi ubicación".
// - 6U.4a: estado del permiso "Permitir todo el tiempo", con la explicación
//   previa que exige Android, y el diario de diagnóstico (sin coordenadas).
// - 6U.4b: "Quién consultó tu ubicación" (auditoría de health, 30 días) y los
//   textos de transparencia: excepción de emergencia (U9) y mejor esfuerzo.
// El permiso por acompañante se elige en "Mis acompañantes".
import { StyleSheet, Text, View } from 'react-native';
import { Boton, Parrafo } from '../ui/components';
import { useEstilos } from '../ui/tema';
import { TEXTO_EMERGENCIA, TEXTO_LIMITE, TEXTO_UBICACION } from './textos';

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

const TEXTO_ESTADO_PEDIDO = {
  respondido: 'Se compartió',
  pendiente: 'Buscando…',
  sin_respuesta: 'El teléfono no respondió',
};

// consulta: { id, motivo: 'pedido'|'caida', quien (nombre o null), estado, solicitado_en }
export function Consulta({ consulta }) {
  const styles = useEstilos(crearEstilos);
  const titulo = consulta.motivo === 'caida'
    ? 'Caída: se compartió con tus acompañantes'
    : `${consulta.quien ?? 'Un acompañante'} consultó tu ubicación`;
  return (
    <View style={styles.entrada}>
      <Text style={styles.entradaTitulo}>{titulo}</Text>
      <Text style={styles.entradaDetalle}>{`${hora(consulta.solicitado_en)} · ${TEXTO_ESTADO_PEDIDO[consulta.estado] ?? consulta.estado}`}</Text>
    </View>
  );
}

export function PermisoUbicacion({ permiso, diario = [], consultas = null, errorConsultas = null, onPedirPermiso, onActualizar, onVaciar }) {
  const styles = useEstilos(crearEstilos);
  return (
    <View style={styles.contenedor}>
      <View style={styles.tarjeta}>
        <Parrafo>{TEXTO_UBICACION}</Parrafo>
        <Parrafo>{TEXTO_EMERGENCIA}</Parrafo>
        <Parrafo suave>{TEXTO_LIMITE}</Parrafo>
        <Parrafo>
          Para que funcione con la app cerrada, Android pide elegir «Permitir todo el tiempo» en los ajustes de ubicación de la app.
        </Parrafo>
        <Text style={styles.estado}>{TEXTO_PERMISO[permiso] ?? 'Revisando el permiso…'}</Text>
        {permiso !== 'todo_el_tiempo' ? (
          <Boton titulo="Permitir todo el tiempo" onPress={onPedirPermiso} />
        ) : null}
      </View>

      <View style={styles.tarjeta}>
        <Text style={styles.subtitulo}>Quién consultó tu ubicación</Text>
        {errorConsultas ? <Parrafo suave>{errorConsultas}</Parrafo> : null}
        {consultas === null && !errorConsultas ? <Parrafo suave>Cargando…</Parrafo> : null}
        {consultas?.length === 0 ? <Parrafo suave>Nadie la consultó en los últimos 30 días.</Parrafo> : null}
        {consultas?.map((c) => <Consulta key={c.id} consulta={c} />)}
      </View>

      <View style={styles.tarjeta}>
        <Text style={styles.subtitulo}>Diagnóstico del teléfono</Text>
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
