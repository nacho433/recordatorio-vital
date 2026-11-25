// Pantalla principal del adulto mayor: tomas y citas del día.
// Lee del teléfono (SQLite), así funciona sin conexión; confirmar es local y
// se sube cuando haya red.
import { useCallback, useEffect, useState } from 'react';
import { Alert, PixelRatio, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Link, router, Stack } from 'expo-router';
import { useAuth } from '@rv/client/react';
import { motor } from '../../sync';
import { abrirAjusteAlarmaExacta, abrirAjustePantallaCompleta, debeOfrecerAlarmaExacta, debeOfrecerPantallaCompleta } from '../../sync/permisos';
import { rangoDelDia } from '@rv/client';
import { TarjetaRecordatorio } from '../../feed/TarjetaRecordatorio';
import { EstadoSync } from '../../feed/EstadoSync';
import { Boton, Mensaje, Parrafo, Titulo } from '../../ui/components';
import { useEstilos, useTema } from '../../ui/tema';
import { useMargenInferior } from '../../ui/margenes';
import { BOTON_AYUDA_DISPONIBLE } from '../../salud/plataforma';
import { ExplicacionAyuda } from '../../salud/ExplicacionAyuda';
import { pedirPermiso } from '../../salud/ubicacion';
import { TarjetaSugerencia } from '../../accesibilidad/TarjetaSugerencia';
import { TarjetaCambioRemoto } from '../../accesibilidad/TarjetaCambioRemoto';
import { estudio } from '../../estudio';
import { agendaPorVozDisponible } from '../../voz/agendaDisponible';

// Estados de Samsung Health en los que no tiene sentido ofrecer la presión con el reloj
const SIN_PRESION_RELOJ = ['no_disponible', 'sin_sdk', 'no_instalado'];

export default function Hoy() {
  const styles = useEstilos(crearEstilos);
  const { TOUCH_MIN } = useTema();
  const { margen } = useMargenInferior(20);
  // Agendar con la voz (5b): botón fijo abajo, en el centro, si el teléfono reconoce la voz
  const [agendaVoz, setAgendaVoz] = useState(false);
  const [altoBotonVoz, setAltoBotonVoz] = useState(TOUCH_MIN);
  const { margen: margenBarra } = useMargenInferior(0);
  const { user, signOut } = useAuth();
  const [filas, setFilas] = useState([]);
  const [estado, setEstado] = useState(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [ofrecerAlarma, setOfrecerAlarma] = useState(false);
  const [ofrecerPantalla, setOfrecerPantalla] = useState(false);
  const [explicarAyuda, setExplicarAyuda] = useState(false);
  const [sugerencia, setSugerencia] = useState(null);
  const [perfil, setPerfil] = useState(null);
  // Presión con el reloj (6R.5b): solo donde Samsung Health puede funcionar
  const [presionReloj, setPresionReloj] = useState(false);

  const cargar = useCallback(async () => {
    const { desde, hasta } = rangoDelDia();
    const delDia = await motor.filasDelRango(user.id, desde, hasta);
    setFilas(delDia);
    // Instrumentación del piloto (8.2b): "confirmar una toma" empieza cuando "Hoy"
    // muestra una toma por confirmar (sin reiniciar el reloj en cada recarga)
    if (delDia.some((f) => f.tipo_origen === 'medicacion' && f.estado !== 'confirmado')) {
      estudio.iniciarTarea('confirmar_toma', { siNoEnCurso: true });
    }
    setEstado(await motor.estado());
    if (BOTON_AYUDA_DISPONIBLE) setExplicarAyuda(!(await motor.ayudaExplicada()));
    // Motor de accesibilidad (8.2a): sugerencia por reglas; la persona decide
    setSugerencia(await motor.sugerenciaAccesibilidad({ escalaSistema: PixelRatio.getFontScale() }).catch(() => null));
    // Cambio de nivel desde afuera (8.3): se avisa y se puede volver atrás
    setPerfil(await motor.perfilAccesibilidad().catch(() => null));
  }, [user.id]);

  useEffect(() => {
    cargar();
    debeOfrecerAlarmaExacta().then(setOfrecerAlarma).catch(() => {});
    debeOfrecerPantallaCompleta().then(setOfrecerPantalla).catch(() => {});
    agendaPorVozDisponible().then(setAgendaVoz).catch(() => {});
    motor.estadoSamsung()
      .then((e) => setPresionReloj(!SIN_PRESION_RELOJ.includes(e)))
      .catch(() => {});
    return motor.suscribir(cargar);
  }, [cargar]);

  async function sincronizar() {
    setSincronizando(true);
    await motor.sincronizar().catch(() => {});
    setSincronizando(false);
  }

  async function salir() {
    await motor.sincronizar().catch(() => {});
    const { pendientes, caidasPendientes, lecturasPendientes } = await motor.estado();
    if (!pendientes && !caidasPendientes && !lecturasPendientes) return signOut();
    const partes = [];
    if (caidasPendientes) partes.push(`${caidasPendientes} ${caidasPendientes === 1 ? 'pedido de ayuda' : 'pedidos de ayuda'}`);
    if (pendientes) partes.push(`${pendientes} ${pendientes === 1 ? 'confirmación' : 'confirmaciones'}`);
    if (lecturasPendientes) partes.push(`${lecturasPendientes} ${lecturasPendientes === 1 ? 'medición de salud' : 'mediciones de salud'}`);
    Alert.alert(
      'Hay datos sin enviar',
      `${partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}` : partes[0]} todavía no ${pendientes + caidasPendientes + lecturasPendientes === 1 ? 'llegó' : 'llegaron'} al servidor. Si salís ahora se pierden. Conectate a internet y esperá un momento.`,
      [{ text: 'Quedarme', style: 'cancel' }, { text: 'Salir igual', style: 'destructive', onPress: signOut }],
    );
  }

  const pendientes = filas.filter((f) => f.estado !== 'confirmado');
  const hechas = filas.filter((f) => f.estado === 'confirmado');

  // Con el botón fijo, el final de la lista suma su alto: nunca tapa el último botón
  const rellenoFinal = agendaVoz ? margen + altoBotonVoz + 16 : margen;

  return (
    <View style={styles.fondo}>
      <ScrollView
        style={styles.fondo}
        contentContainerStyle={[styles.contenido, { paddingBottom: rellenoFinal }]}
        refreshControl={<RefreshControl refreshing={sincronizando} onRefresh={sincronizar} />}
      >
        <Stack.Screen options={{ title: 'Hoy' }} />
        <Titulo>Hola, {user.nombre_completo.split(' ')[0]}</Titulo>
        {/* Siempre a mano, arriba de todo; abre la confirmación por segundo toque */}
        {BOTON_AYUDA_DISPONIBLE ? (
          <Boton titulo="Necesito ayuda" variante="emergencia" onPress={() => router.push('/ayuda')} />
        ) : null}
        {BOTON_AYUDA_DISPONIBLE && explicarAyuda ? (
          <ExplicacionAyuda
            pedirPermiso={pedirPermiso}
            onListo={async () => { await motor.marcarAyudaExplicada(); setExplicarAyuda(false); }}
          />
        ) : null}
        <EstadoSync estado={estado} />
        <TarjetaCambioRemoto
          perfil={perfil}
          onVolver={() => motor.elegirNivel(perfil.cambio_remoto.anterior, { ajusteManual: true })}
          onAceptar={() => motor.descartarCambioRemoto()}
        />
        <TarjetaSugerencia
          sugerencia={sugerencia}
          onResponder={async (si) => { const s = sugerencia; setSugerencia(null); await motor.responderSugerencia(s, si); }}
        />
        {/* Carga manual de presión (6R.1b): en el lugar de la antigua tarjeta del reloj */}
        <Link href="/presion" asChild><Boton titulo="Cargar mi presión" variante="secundario" /></Link>
        {/* Presión automática (6R.5b): el agregado en los Samsung compatibles */}
        {presionReloj ? (
          <Link href="/presion-reloj" asChild><Boton titulo="Medir mi presión con el reloj" variante="secundario" /></Link>
        ) : null}

        {ofrecerAlarma ? (
          <View style={styles.permiso}>
            <Mensaje tipo="aviso">Para que tus recordatorios suenen justo a horario, el teléfono necesita un permiso de alarmas.</Mensaje>
            <Boton
              titulo="Dar permiso de alarmas"
              onPress={async () => { await abrirAjusteAlarmaExacta().catch(() => {}); setOfrecerAlarma(false); }}
            />
          </View>
        ) : null}

        {ofrecerPantalla ? (
          <View style={styles.permiso}>
            <Mensaje tipo="aviso">Para que la alarma de tus remedios se vea en grande aunque el teléfono esté bloqueado, hace falta un permiso más.</Mensaje>
            <Boton
              titulo="Dar permiso de pantalla completa"
              onPress={async () => { await Promise.resolve(abrirAjustePantallaCompleta()).catch(() => {}); setOfrecerPantalla(false); }}
            />
          </View>
        ) : null}

        {filas.length === 0 ? <Parrafo>No tenés remedios ni citas para hoy.</Parrafo> : null}
        {pendientes.map((f) => (
          <TarjetaRecordatorio
            key={f.id}
            fila={f}
            onConfirmar={(x) => motor.confirmar(x.id).then(() => estudio.terminarTarea('confirmar_toma', 1))}
            onVoz={(x) => router.push(`/voz/${x.id}`)}
            onGuia={(x) => router.push(`/medir-presion/${x.id}`)}
          />
        ))}
        {hechas.length ? <Parrafo suave>Hechos hoy</Parrafo> : null}
        {hechas.map((f) => <TarjetaRecordatorio key={f.id} fila={f} />)}

        <View style={styles.acciones}>
          <Link href="/medicamento-nuevo" asChild><Boton titulo="Agregar remedio" variante="secundario" /></Link>
          <Link href="/cita-nueva" asChild><Boton titulo="Agregar cita" variante="secundario" /></Link>
          <Link href="/vinculos" asChild><Boton titulo="Mis acompañantes" variante="secundario" /></Link>
          <Link href="/asistente" asChild><Boton titulo="Hablar con el asistente" variante="secundario" /></Link>
          <Link href="/accesibilidad" asChild><Boton titulo="Tamaño y contraste" variante="secundario" /></Link>
          <Boton titulo="Salir" variante="peligro" onPress={salir} />
        </View>
      </ScrollView>
      {agendaVoz ? (
        <View pointerEvents="box-none" style={[styles.flotante, { bottom: margenBarra + 12 }]}>
          <View style={styles.botonVoz} onLayout={(e) => setAltoBotonVoz(e.nativeEvent.layout.height)}>
            <Boton titulo="🎤 Agendar con la voz" etiqueta="Agendar con la voz" onPress={() => router.push('/agendar-voz')} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const crearEstilos = ({ colors, espacio }) => StyleSheet.create({
  fondo: { flex: 1, backgroundColor: colors.fondo },
  // Mismo lugar y mismo elemento en los 3 niveles; solo crece con el tema (regla 7.6)
  flotante: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  botonVoz: { width: '80%', maxWidth: 380, borderRadius: 16, elevation: 6, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6, shadowOffset: { width: 0, height: 3 } },
  contenido: { padding: 20, gap: espacio },
  acciones: { gap: espacio - 4, marginTop: 12 },
  permiso: { gap: 10 },
});
