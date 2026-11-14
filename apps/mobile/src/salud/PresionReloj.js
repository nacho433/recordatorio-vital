// Presión con el reloj (Fase 6R.5b, regla 7.5): la persona se mide con el
// Galaxy Watch y Samsung Health Monitor, y la app trae la medición de Samsung
// Health sola, sin cargar números. La carga manual sigue siempre a mano: es la
// base garantizada.
//
// Regla 7.1: la pantalla nunca muestra ni juzga valores. Solo dice si la
// medición llegó. La app no es un dispositivo médico: el valor lo produce
// Samsung Health Monitor.
// Presentación pura: el estado y las acciones llegan por props (motor).
import { useState } from 'react';
import { View } from 'react-native';
import { AVISO_RELOJ, AVISO_VERIFICACION } from '@rv/client';
import { Boton, Mensaje, Parrafo, Titulo } from '../ui/components';

// Qué decir en cada estado del módulo nativo (Medicion.kt), en lenguaje simple
export const TEXTOS_ESTADO = {
  sin_permiso: 'Para traer tu presión del reloj, Recordatorio Vital necesita permiso para leer tus mediciones de presión en Samsung Health. No lee otros datos y no cambia nada en Samsung Health.',
  modo_desarrollador: 'Falta un ajuste en Samsung Health de este teléfono. Pedile a quien te acompaña en la prueba que lo active.',
  no_instalado: 'Este teléfono no tiene Samsung Health. Podés cargar tu presión a mano.',
  actualizar: 'Samsung Health necesita actualizarse. Actualizalo desde la tienda del teléfono y volvé a intentar.',
  deshabilitado: 'Samsung Health está desactivado en este teléfono. Activalo en los ajustes y volvé a intentar.',
  sin_inicializar: 'Abrí Samsung Health una vez y completá sus primeros pasos. Después volvé a intentar.',
  no_disponible: 'Esta función no está disponible en este teléfono. Podés cargar tu presión a mano.',
  sin_sdk: 'Esta función no está disponible en esta versión de la app. Podés cargar tu presión a mano.',
  error: 'No pudimos comunicarnos con Samsung Health. Probá de nuevo en un rato, o cargá tu presión a mano.',
};

export const PASOS_MEDIR = [
  'En el reloj, abrí Samsung Health Monitor.',
  'Elegí "Presión arterial" y tocá "Medir". Quedate sentado, con el brazo apoyado, sin hablar ni moverte.',
  'Cuando el reloj termine, tocá "Ya me medí".',
];

export function PresionReloj({ estado, onConectar, onBuscar, onCargarAMano, onVolver }) {
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);
  // Aviso de verificación (6R.6b): calidad del dato en el momento, sin número;
  // no se guarda ni se envía (verificarLecturaReloj en @rv/client)
  const [verificar, setVerificar] = useState(false);

  async function hacer(accion) {
    setOcupado(true);
    setAviso(null);
    try {
      await accion();
    } finally {
      setOcupado(false);
    }
  }

  const conectar = () => hacer(async () => {
    const r = await onConectar();
    if (r !== 'listo' && r !== 'sin_permiso') setAviso({ tipo: 'aviso', texto: TEXTOS_ESTADO[r] ?? TEXTOS_ESTADO.error });
  });

  const buscar = () => hacer(async () => {
    const { llego, sinConexion, verificar: hayQueVerificar } = await onBuscar();
    setVerificar(Boolean(hayQueVerificar));
    if (llego) {
      setAviso({
        tipo: 'ok',
        texto: sinConexion
          ? 'Listo, recibimos tu medición. Se envía sola cuando vuelva la conexión.'
          : 'Listo, recibimos tu medición.',
      });
    } else {
      setAviso({ tipo: 'aviso', texto: 'Todavía no llegó la medición del reloj. Esperá un momento y volvé a tocar "Ya me medí".' });
    }
  });

  const aMano = <Boton titulo="Cargar mi presión a mano" variante="secundario" onPress={onCargarAMano} />;

  if (estado == null) {
    return <Parrafo>Revisando Samsung Health…</Parrafo>;
  }

  return (
    <View style={{ gap: 16 }}>
      <Titulo>Presión con el reloj</Titulo>
      {estado === 'listo' ? (
        <>
          {PASOS_MEDIR.map((paso, i) => <Parrafo key={paso}>{`${i + 1}. ${paso}`}</Parrafo>)}
          <Boton titulo="Ya me medí" onPress={buscar} cargando={ocupado} deshabilitado={ocupado} />
        </>
      ) : (
        <>
          <Parrafo>{TEXTOS_ESTADO[estado] ?? TEXTOS_ESTADO.error}</Parrafo>
          {estado === 'sin_permiso' ? (
            <Boton titulo="Conectar Samsung Health" onPress={conectar} cargando={ocupado} deshabilitado={ocupado} />
          ) : null}
        </>
      )}
      {aviso ? <Mensaje tipo={aviso.tipo}>{aviso.texto}</Mensaje> : null}
      {verificar ? (
        <View style={{ gap: 8 }}>
          <Mensaje tipo="aviso">{AVISO_VERIFICACION}</Mensaje>
          <Boton titulo="Medir con el tensiómetro de brazo" onPress={onCargarAMano} />
        </View>
      ) : null}
      {/* Aviso permanente (C2): el reloj es aproximado; la referencia es el tensiómetro de brazo */}
      <Parrafo suave>{AVISO_RELOJ}</Parrafo>
      <Parrafo suave>La medición la hace Samsung Health Monitor en el reloj. Recordatorio Vital la guarda y la muestra; no reemplaza la consulta médica.</Parrafo>
      {aMano}
      <Boton titulo="Volver a Hoy" variante="secundario" onPress={onVolver} />
    </View>
  );
}
