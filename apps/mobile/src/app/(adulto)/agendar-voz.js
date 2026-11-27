// Agendar un remedio o una cita con la voz (Fase 5b, V.3).
// La app pregunta, escucha (en el teléfono, sin enviar audio), lee lo que
// entendió y guarda solo con un "sí". Cada pregunta tiene también sus botones:
// la voz es una ayuda, no la única forma. Al guardar, el aviso verde confirma
// y se vuelve a "Hoy"; si falla, el aviso rojo y las opciones para seguir.
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, Stack } from 'expo-router';
import { useAuth } from '@rv/client/react';
import { TIPOS_AGENDA } from '@rv/client';
import { crearAgendaReal } from '../../voz';
import { motor } from '../../sync';
import { stt } from '../../voz/adaptadores';
import { Boton, Mensaje, Pantalla, Titulo } from '../../ui/components';
import { useEstilos } from '../../ui/tema';
import { textoDeFalla, useAviso } from '../../ui/aviso';

const ACTIVAS = ['preparando', 'hablando', 'escuchando', 'interpretando'];
const TERMINALES = ['alternativa', 'no_disponible', 'error'];

export function textoDeFase(estado) {
  switch (estado.fase) {
    case 'preparando': return 'Preparando…';
    case 'hablando': return estado.mensaje;
    case 'escuchando': return '🎤 Te escucho…';
    case 'interpretando': return 'Un momento…';
    case 'guardando': return 'Guardando…';
    default: return estado.mensaje ?? ' ';
  }
}

export function PantallaAgendarVoz({ crearAgenda }) {
  const s = useEstilos(crearEstilos);
  const { mostrar } = useAviso();
  const [estado, setEstado] = useState({ fase: 'inicial' });
  const [descargando, setDescargando] = useState(false);
  const agenda = useMemo(() => crearAgenda(), [crearAgenda]);
  const montada = useRef(true);

  function empezar() {
    agenda.iniciar().then((fin) => {
      // Guardado o cancelado a pedido: de vuelta a "Hoy" (el aviso sigue a la vista)
      if (montada.current && ['guardado', 'cancelada'].includes(fin.fase)) router.back();
    });
  }

  useEffect(() => {
    montada.current = true;
    const baja = agenda.suscribir((e) => { if (montada.current) setEstado(e); });
    empezar();
    return () => {
      montada.current = false;
      baja();
      agenda.cancelar();
    };
    // empezar solo depende de la agenda
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agenda]);

  // El aviso de resultado, una sola vez por resultado
  const ultimoAviso = useRef(null);
  useEffect(() => {
    if (estado.fase === ultimoAviso.current) return;
    if (estado.fase === 'guardado') {
      mostrar({ tipo: 'exito', texto: estado.tipo === TIPOS_AGENDA.CITA ? 'Cita agendada' : 'Remedio agendado' });
      // Lo nuevo se trae ya del servidor (sin esperar): "Hoy" lo muestra y sus
      // alarmas quedan programadas aunque después falte la red
      motor.sincronizar().catch(() => {});
    } else if (estado.fase === 'error') {
      mostrar({ tipo: 'error', texto: textoDeFalla({ isNetwork: estado.sinConexion }) });
    }
    ultimoAviso.current = estado.fase;
  }, [estado.fase, estado.tipo, estado.sinConexion, mostrar]);

  async function descargarIdioma() {
    setDescargando(true);
    try {
      await stt.descargarIdioma(estado.idioma);
    } finally {
      setDescargando(false);
    }
  }

  const activa = ACTIVAS.includes(estado.fase);
  const terminal = TERMINALES.includes(estado.fase);
  const paso = estado.paso;
  const tipo = estado.tipo;

  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Agendar con la voz' }} />
      <Titulo>Agendar con la voz</Titulo>

      <View
        accessibilityLiveRegion="polite"
        style={[s.estado, estado.fase === 'escuchando' && s.escuchando, estado.fase === 'guardado' && s.ok]}
      >
        <Text style={s.textoEstado}>{textoDeFase(estado)}</Text>
        {estado.oido && activa ? <Text style={s.oido}>Escuché: «{estado.oido}»</Text> : null}
      </View>

      {estado.resumen && paso === 'confirmar' ? <Mensaje tipo="aviso">{estado.resumen}</Mensaje> : null}
      {estado.fase === 'no_disponible' && estado.motivo === 'idioma_no_descargado' ? (
        <Boton titulo="Descargar el español" onPress={descargarIdioma} cargando={descargando} variante="secundario" />
      ) : null}

      {activa && paso === 'tipo' ? (
        <>
          <Boton titulo="Medicación" variante="secundario" onPress={() => agenda.responder(TIPOS_AGENDA.MEDICACION)} />
          <Boton titulo="Turno" variante="secundario" onPress={() => agenda.responder(TIPOS_AGENDA.CITA)} />
        </>
      ) : null}
      {activa && paso === 'confirmar' ? (
        <>
          <Boton titulo="Sí, guardar" variante="exito" onPress={() => agenda.responder('confirmar')} />
          <Boton titulo="No, corregir" variante="secundario" onPress={() => agenda.responder('negar')} />
        </>
      ) : null}
      {activa ? <Boton titulo="Cancelar" variante="peligro" onPress={() => agenda.responder(TIPOS_AGENDA.CANCELAR)} /> : null}

      {terminal ? (
        <>
          {tipo !== TIPOS_AGENDA.CITA ? (
            <Boton titulo="Cargar el remedio con el formulario" variante="secundario" onPress={() => router.replace('/medicamento-nuevo')} />
          ) : null}
          {tipo !== TIPOS_AGENDA.MEDICACION ? (
            <Boton titulo="Cargar el turno con el formulario" variante="secundario" onPress={() => router.replace('/cita-nueva')} />
          ) : null}
          {estado.motivo !== 'version' ? <Boton titulo="Volver a intentar con la voz" variante="secundario" onPress={empezar} /> : null}
          <Boton titulo="Volver" onPress={() => router.back()} />
        </>
      ) : null}
    </Pantalla>
  );
}

export default function AgendarVoz() {
  const { user } = useAuth();
  const crear = useMemo(() => () => crearAgendaReal(user.id), [user.id]);
  return <PantallaAgendarVoz crearAgenda={crear} />;
}

const crearEstilos = ({ colors, font, bordeAncho }) => StyleSheet.create({
  estado: { minHeight: 120, borderRadius: 14, padding: 20, backgroundColor: colors.tarjeta, justifyContent: 'center', gap: 8 },
  escuchando: { backgroundColor: colors.primarioFondo, borderWidth: bordeAncho + 1, borderColor: colors.primario },
  ok: { backgroundColor: colors.exitoFondo },
  textoEstado: { fontSize: font.grande, color: colors.texto, fontWeight: '600' },
  oido: { fontSize: font.normal, color: colors.textoSuave },
});
