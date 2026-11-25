// Regla 7.6: el motor de accesibilidad NUNCA reubica elementos ni altera la
// estructura de la interfaz. Este test lo verifica: renderiza las pantallas y
// componentes principales y compara su árbol SIN estilos (tipo, rol, etiqueta
// accesible, testID y texto, en orden) contra una referencia fijada ANTES del
// refactor del tema (Fase 8.1) y, en los 3 niveles, contra esa misma referencia.
import { render, screen, waitFor } from '@testing-library/react-native';
import { AuthProvider } from '@rv/client/react';
import { NIVELES_ORDEN } from '@rv/client';
import { conNivel } from '../testing/conNivel';
import Hoy from '../app/(adulto)/hoy';
import Login from '../app/login';
import { TarjetaRecordatorio } from '../feed/TarjetaRecordatorio';
import { PedidoDeAyuda } from '../salud/PedidoDeAyuda';
import { ExplicacionAyuda } from '../salud/ExplicacionAyuda';
import { FormularioPresion } from '../salud/FormularioPresion';
import { PresionReloj } from '../salud/PresionReloj';
import { GuiaPresion } from '../salud/GuiaPresion';
import { Conversacion } from '../asistente/Conversacion';
import { TarjetaSugerencia } from '../accesibilidad/TarjetaSugerencia';
import { TarjetaCambioRemoto } from '../accesibilidad/TarjetaCambioRemoto';
import { SelectorDeNivel } from '../accesibilidad/SelectorDeNivel';
import { PermisoUbicacion } from '../ubicacion/PermisoUbicacion';
import { Campo, Mensaje, Opciones } from '../ui/components';
import { PantallaAgendarVoz } from '../app/(adulto)/agendar-voz';

jest.mock('expo-router', () => {
  const { Text } = require('react-native');
  return {
    Stack: { Screen: () => null },
    Redirect: ({ href }) => <Text>redirect:{href}</Text>,
    Link: ({ children }) => children,
    router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  };
});

// "Hoy" con el botón de ayuda visible (como en Android) y datos fijos
jest.mock('../salud/plataforma', () => ({ BOTON_AYUDA_DISPONIBLE: true }));
// "Agendar con la voz" visible (5b): el botón fijo es parte de la estructura de "Hoy"
jest.mock('../voz/agendaDisponible', () => ({ agendaPorVozDisponible: async () => true }));
jest.mock('../estudio', () => ({
  estudio: { iniciarTarea: jest.fn(), terminarTarea: jest.fn(), descartarTarea: jest.fn(), toqueAccidental: jest.fn(), toqueFallido: jest.fn() },
  CODIGO_PILOTO: '',
}));
jest.mock('../sync/permisos', () => ({
  debeOfrecerAlarmaExacta: async () => true, abrirAjusteAlarmaExacta: async () => {},
  // la tarjeta de pantalla completa (alarma nativa) no se muestra: la referencia no cambia
  debeOfrecerPantallaCompleta: async () => false, abrirAjustePantallaCompleta: async () => {},
}));
jest.mock('../sync', () => {
  const fila = (id, h, estado, titulo, tipo = 'medicacion') => ({
    id, tipo_origen: tipo, origen_id: 'o1', titulo, estado, canal_confirmacion: null,
    programado_para: new Date(2026, 9, 20, h, 0).toISOString(),
  });
  return {
    motor: {
      filasDelRango: async () => [
        fila('a', 8, 'confirmado', 'Enalapril 10 mg'),
        fila('b', 20, 'pendiente', 'Metformina 500 mg'),
        fila('c', 15, 'pendiente', 'Cardiólogo — 15:00', 'cita'),
      ],
      estado: async () => ({ ultimaSyncOk: null, pendientes: 0, caidasPendientes: 0, lecturasPendientes: 0 }),
      ayudaExplicada: async () => false,
      sugerenciaAccesibilidad: async () => null,
      perfilAccesibilidad: async () => ({ nivel: 'estandar', cambio_remoto: null }),
      // Sin Samsung Health: "Hoy" queda igual a su referencia
      estadoSamsung: async () => 'no_disponible',
      suscribir: () => () => {},
      sincronizar: async () => ({}),
      confirmar: async () => true,
    },
  };
});

// Árbol sin estilos: solo lo que define la estructura y el contenido
// Las fechas con toLocaleString separan "a. m." con un espacio especial (U+202F o
// U+00A0) según la versión de ICU de Node: se normaliza para que la referencia
// no dependa del entorno
const espacios = (t) => t.replace(/[  ]/g, ' ');

function arbol(n) {
  if (n == null) return null;
  if (typeof n === 'string' || typeof n === 'number') return espacios(String(n));
  if (Array.isArray(n)) return n.map(arbol);
  const p = n.props ?? {};
  const nodo = { tipo: n.type };
  if (p.accessibilityRole) nodo.rol = p.accessibilityRole;
  if (p.accessibilityLabel) nodo.etiqueta = espacios(p.accessibilityLabel);
  if (p.testID) nodo.testID = p.testID;
  if (n.children?.length) nodo.hijos = n.children.map(arbol);
  return nodo;
}

// Agenda por voz detenida en un paso (no habla ni escucha)
const agendaFija = (estado) => () => ({
  iniciar: () => new Promise(() => {}), responder: () => {}, cancelar: () => {}, getEstado: () => estado,
  suscribir: (fn) => { fn(estado); return () => {}; },
});
const AGENDA_TIPO = agendaFija({ fase: 'escuchando', paso: 'tipo' });
const AGENDA_CONFIRMAR = agendaFija({
  fase: 'escuchando', paso: 'confirmar', tipo: 'medicacion', oido: 'sí',
  resumen: 'Vas a agendar Enalapril, todos los días, a las 8 de la mañana. ¿Está bien?',
});

const ADULTO = { id: 'u1', rol: 'adulto_mayor', nombre_completo: 'Rosa Pérez', email: 'rosa@test.com' };
// Estados estables: useSyncExternalStore exige el mismo objeto mientras no cambie
const CON_SESION = { status: 'signedIn', user: ADULTO };
const SIN_SESION = { status: 'signedOut', user: null };
const conSesion = (ui, estado = CON_SESION) => {
  const controller = {
    getState: () => estado,
    subscribe: () => () => {}, restore: async () => {}, signIn: jest.fn(), signUp: jest.fn(), signOut: jest.fn(),
  };
  return <AuthProvider controller={controller}>{ui}</AuthProvider>;
};

const fila = (estado) => ({
  id: 'x', tipo_origen: 'medicacion', origen_id: 'o', titulo: 'Enalapril 10 mg', estado, canal_confirmacion: null,
  programado_para: new Date(2026, 9, 20, 20, 0).toISOString(),
});
const nada = () => {};

// Cada caso: cómo renderizar y qué texto esperar cuando terminó de cargar
const CASOS = {
  hoy: { ui: () => conSesion(<Hoy />), listo: ['Metformina 500 mg', 'Agendar con la voz'] },
  // Agendar con la voz (5b): la pregunta del tipo y la confirmación, con sus botones
  agendar_voz_tipo: { ui: () => <PantallaAgendarVoz crearAgenda={AGENDA_TIPO} />, listo: 'Medicación' },
  agendar_voz_confirmar: { ui: () => <PantallaAgendarVoz crearAgenda={AGENDA_CONFIRMAR} />, listo: 'Sí, guardar' },
  login: { ui: () => conSesion(<Login />, SIN_SESION), listo: 'Ingresar' },
  tarjeta_pendiente: { ui: () => <TarjetaRecordatorio fila={fila('pendiente')} onConfirmar={nada} onVoz={nada} />, listo: 'Ya la tomé' },
  tarjeta_hecha: { ui: () => <TarjetaRecordatorio fila={fila('confirmado')} />, listo: 'Hecho ✓' },
  pedido_de_ayuda: {
    ui: () => <PedidoDeAyuda pedirAyuda={nada} obtenerUbicacion={nada} acompanantes={async () => []} llamar={nada} onCerrar={nada} />,
    listo: '¿Pedir ayuda?',
  },
  explicacion_ayuda: { ui: () => <ExplicacionAyuda pedirPermiso={nada} onListo={nada} />, listo: 'No, sin ubicación' },
  formulario_presion: {
    ui: () => <FormularioPresion onGuardar={nada} onVolver={nada} />,
    listo: 'Pulso (opcional)',
  },
  tarjeta_control_presion: {
    ui: () => <TarjetaRecordatorio fila={{ ...fila('pendiente'), tipo_origen: 'medicion_presion', titulo: 'Tomarte la presión' }} onGuia={nada} />,
    listo: 'Cómo prepararme',
  },
  guia_presion: {
    ui: () => <GuiaPresion relojDisponible onTensiometro={nada} onReloj={nada} onOtroEquipo={nada} hablar={nada} detener={nada} />,
    listo: 'Empezar los 5 minutos',
  },
  presion_reloj: {
    ui: () => <PresionReloj estado="listo" onConectar={nada} onBuscar={nada} onCargarAMano={nada} onVolver={nada} />,
    listo: 'Ya me medí',
  },
  conversacion: {
    ui: () => <Conversacion enviar={nada} contexto={nada} hablar={nada} detener={nada} acompanantes={nada} llamar={nada} />,
    listo: 'Enviar',
  },
  sugerencia_accesibilidad: {
    ui: () => (
      <TarjetaSugerencia
        sugerencia={{ regla: 'R3', nivelSugerido: 'asistido', motivo: 'Notamos algunos toques sin querer en los botones.', pregunta: '¿Querés letras y botones más grandes?' }}
        onResponder={nada}
      />
    ),
    listo: 'Sí, más grande',
  },
  cambio_remoto: {
    ui: () => <TarjetaCambioRemoto perfil={{ nivel: 'maximo', cambio_remoto: { anterior: 'estandar' } }} onVolver={nada} onAceptar={nada} />,
    listo: 'Así está bien',
  },
  selector_de_nivel: { ui: () => <SelectorDeNivel nivel='asistido' onElegir={nada} />, listo: 'Elegido' },
  // Fase 6U.4a: permiso "todo el tiempo" y diario de diagnóstico
  permiso_ubicacion: {
    ui: () => (
      <PermisoUbicacion
        permiso="solo_en_uso"
        diario={[{ en: '2026-11-18T10:00:00.000Z', pedido: '3f2a9c1e', motivo: 'pedido', via: 'expo:background', permiso: 'todo_el_tiempo', resultado: 'enviada', fuente: 'actual', ms_posicion: 4200, ms_total: 4800 }]}
        consultas={[{ id: 'p1', motivo: 'pedido', quien: 'Juan', estado: 'respondido', solicitado_en: '2026-11-18T10:00:00.000Z' }]}
        onPedirPermiso={nada} onActualizar={nada} onVaciar={nada}
      />
    ),
    listo: 'Permitir todo el tiempo',
  },
  componentes_base: {
    ui: () => (
      <>
        <Campo etiqueta="Nombre" value="" onChangeText={nada} error="Falta el nombre" />
        <Mensaje tipo="aviso">Aviso de prueba</Mensaje>
        <Opciones etiqueta="Período" valor="a" onChange={nada} opciones={[{ valor: 'a', etiqueta: 'A' }, { valor: 'b', etiqueta: 'B' }]} />
      </>
    ),
    listo: 'Aviso de prueba',
  },
};

async function arbolDe(caso, nivel) {
  const { toJSON, unmount } = render(conNivel(nivel, CASOS[caso].ui()));
  const listos = [].concat(CASOS[caso].listo);
  await waitFor(() => listos.forEach((t) => expect(screen.getAllByText(t, { exact: false }).length).toBeGreaterThan(0)));
  const a = arbol(toJSON());
  unmount();
  return a;
}

describe('estructura de la interfaz (regla 7.6)', () => {
  it.each(Object.keys(CASOS))('%s: igual a la referencia y en los 3 niveles', async (caso) => {
    const referencia = await arbolDe(caso, 'estandar');
    expect(referencia).toMatchSnapshot();
    for (const nivel of NIVELES_ORDEN) {
      expect(await arbolDe(caso, nivel)).toEqual(referencia);
    }
  });
});
