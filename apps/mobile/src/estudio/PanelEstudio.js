// Pantallas de la sesión de estudio (Fase 8.2b), para quien supervisa el piloto.
// Presentación pura: los datos y las acciones llegan por props.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Boton, Campo, Mensaje, Opciones, Parrafo, Titulo } from '../ui/components';
import { useEstilos } from '../ui/tema';
import { CODIGO_VALIDO } from './servicio';

const NOMBRE_TAREA = {
  confirmar_toma: 'Confirmar una toma', cargar_remedio: 'Cargar un remedio', pedir_ayuda: 'Pedir ayuda',
  cancelar_ayuda: 'Cancelar ayuda', responder_voz: 'Responder por voz', cargar_presion: 'Cargar la presión',
};
const FASES = [{ valor: 'linea_base', etiqueta: 'Línea base' }, { valor: 'sistema', etiqueta: 'Sistema' }];

// Acceso con el código del piloto (EXPO_PUBLIC_CODIGO_PILOTO). Límite honesto:
// evita la entrada accidental de la persona; no es seguridad fuerte.
export function AccesoPiloto({ codigoEsperado, onAcceso }) {
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState(null);
  if (!codigoEsperado) {
    return <Mensaje tipo="aviso">La sesión de estudio no está habilitada en esta versión de la app (falta EXPO_PUBLIC_CODIGO_PILOTO al compilar).</Mensaje>;
  }
  return (
    <View style={{ gap: 12 }}>
      <Parrafo>Esta sección es para quien supervisa el piloto.</Parrafo>
      <Campo etiqueta="Código del piloto" value={codigo} onChangeText={setCodigo} secureTextEntry autoCapitalize="none" />
      <Mensaje>{error}</Mensaje>
      <Boton
        titulo="Entrar"
        onPress={() => (codigo === codigoEsperado ? onAcceso() : setError('El código no es correcto.'))}
      />
    </View>
  );
}

export function ResumenSesion({ r }) {
  const styles = useEstilos(crearEstilos);
  const tareas = Object.entries(r.tareas);
  return (
    <View style={styles.resumen}>
      <Text style={styles.dato}>Toques fallidos: {r.toques_fallidos}</Text>
      <Text style={styles.dato}>Toques accidentales: {r.toques_accidentales}</Text>
      {tareas.length === 0 ? <Text style={styles.dato}>Sin tareas registradas.</Text> : null}
      {tareas.map(([t, v]) => (
        <Text key={t} style={styles.dato}>
          {NOMBRE_TAREA[t] ?? t}: {v.exitosas} de {v.cantidad} completadas · mediana {v.mediana_ms === null ? '—' : `${(v.mediana_ms / 1000).toFixed(1)} s`}
        </Text>
      ))}
    </View>
  );
}

export function PanelEstudio({ sesion, resumenActual, cerradas, porConfirmar, mensaje, onAbrir, onCerrar, onExportar, onConfirmarExportacion, onBorrarExportadas }) {
  const [codigo, setCodigo] = useState('');
  const [fase, setFase] = useState('linea_base');
  const [error, setError] = useState(null);
  const exportables = cerradas.filter((c) => !c.sesion.exportada_en).length;
  const exportadas = cerradas.filter((c) => c.sesion.exportada_en).length;

  return (
    <View style={{ gap: 16 }}>
      <Titulo>Sesión de estudio</Titulo>
      <Parrafo suave>Registro anónimo, solo en este teléfono: se identifica con un código de participante, nunca con el nombre.</Parrafo>
      <Mensaje tipo="ok">{mensaje}</Mensaje>

      {sesion ? (
        <View style={{ gap: 12 }}>
          <Parrafo>Sesión abierta: participante {sesion.codigo_participante}, fase {sesion.fase === 'linea_base' ? 'línea base' : 'sistema'}.</Parrafo>
          {resumenActual ? <ResumenSesion r={resumenActual} /> : null}
          <Boton titulo="Cerrar sesión de estudio" variante="peligro" onPress={onCerrar} />
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          <Campo
            etiqueta="Código de participante"
            value={codigo}
            onChangeText={setCodigo}
            autoCapitalize="characters"
            placeholder="Por ejemplo, P07"
            error={error}
          />
          <Opciones etiqueta="Fase" opciones={FASES} valor={fase} onChange={setFase} />
          <Boton
            titulo="Iniciar sesión de estudio"
            onPress={() => {
              if (!CODIGO_VALIDO.test(codigo.trim())) return setError('Usá solo letras, números o guiones (2 a 20), sin el nombre de la persona.');
              setError(null);
              return onAbrir({ codigo: codigo.trim(), fase });
            }}
          />
        </View>
      )}

      <Titulo>Sesiones cerradas</Titulo>
      {cerradas.length === 0 ? <Parrafo>Todavía no hay sesiones cerradas.</Parrafo> : null}
      {cerradas.map(({ sesion: s, resumen }) => (
        <View key={s.id} style={{ gap: 6 }}>
          <Parrafo>{s.codigo_participante} · {s.fase === 'linea_base' ? 'línea base' : 'sistema'}{s.exportada_en ? ' · exportada' : ''}</Parrafo>
          <ResumenSesion r={resumen} />
        </View>
      ))}

      {porConfirmar ? (
        <View style={{ gap: 12 }}>
          <Parrafo>¿El archivo se guardó o se envió bien?</Parrafo>
          <Boton titulo="Sí, se guardó" variante="exito" onPress={() => onConfirmarExportacion(true)} />
          <Boton titulo="No, todavía no" variante="secundario" onPress={() => onConfirmarExportacion(false)} />
        </View>
      ) : (
        <Boton titulo={`Exportar CSV (${exportables})`} deshabilitado={exportables === 0} onPress={onExportar} />
      )}
      <Boton titulo={`Borrar sesiones exportadas (${exportadas})`} variante="peligro" deshabilitado={exportadas === 0} onPress={onBorrarExportadas} />
    </View>
  );
}

const crearEstilos = ({ colors, font }) => StyleSheet.create({
  resumen: { gap: 4, padding: 12, borderRadius: 10, backgroundColor: colors.tarjeta },
  dato: { fontSize: font.chico, color: colors.texto },
});
