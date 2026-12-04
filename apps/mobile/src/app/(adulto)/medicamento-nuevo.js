// Alta básica de un medicamento con sus horarios.
// Se registra lo que indicó el médico: la app no sugiere ni valida dosis (regla 7.1).
// Duración (Fase 5c): "Sin fecha de fin" (como siempre) o "Por un tiempo", que
// empieza hoy y muestra la fecha de la última toma. No hay duración por defecto.
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router, Stack } from 'expo-router';
import { useAuth } from '@rv/client/react';
import { endpoints } from '../../services';
import { motor } from '../../sync';
import {
  fechaLarga, fechasDeTratamiento, mensajeDeError, normalizarHora, validarDuracion, validarMedicamento,
} from '@rv/client';
import { Boton, Campo, CampoFechaHora, Mensaje, Opciones, Pantalla, Parrafo, Titulo } from '../../ui/components';
import { estudio } from '../../estudio';
import { textoDeFalla, useAviso } from '../../ui/aviso';

export default function MedicamentoNuevo() {
  const { user } = useAuth();
  const { mostrar } = useAviso();
  const [nombre, setNombre] = useState('');
  const [dosis, setDosis] = useState('');
  const [horarios, setHorarios] = useState(['08:00']);
  const [duracion, setDuracion] = useState('sin_fin');
  const [cantidad, setCantidad] = useState('');
  const [unidad, setUnidad] = useState('dias');
  const [errores, setErrores] = useState({});
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);

  // Instrumentación del piloto (8.2b): de abrir el formulario a guardar; si se
  // sale sin guardar, la tarea no se completó
  useEffect(() => {
    estudio.iniciarTarea('cargar_remedio');
    return () => { estudio.terminarTarea('cargar_remedio', 0); };
  }, []);

  const setHora = (i) => (v) => setHorarios((hs) => hs.map((h, j) => (j === i ? v : h)));

  const temporal = duracion === 'temporal';
  const fechas = fechasDeTratamiento({ temporal, cantidad, unidad });

  async function guardar() {
    const e = validarMedicamento({ nombre, horarios });
    const eDuracion = temporal ? validarDuracion({ cantidad, unidad }) : null;
    if (eDuracion) e.duracion = eDuracion;
    setErrores(e);
    if (Object.keys(e).length) return;
    setGuardando(true);
    setError(null);
    try {
      await endpoints.createMedication(user.id, {
        nombre: nombre.trim(),
        ...(dosis.trim() && { dosis: dosis.trim() }),
        ...fechas,
        horarios: horarios.map((h) => ({ hora: normalizarHora(h) })),
      });
      await estudio.terminarTarea('cargar_remedio', 1);
      mostrar({ tipo: 'exito', texto: 'Remedio agendado' });
      // El servidor ya generó las tomas: se traen ahora, sin esperar, para que
      // "Hoy" las muestre y sus alarmas queden programadas aunque después falte la red
      motor.sincronizar().catch(() => {});
      router.back();
    } catch (err) {
      setError(mensajeDeError(err));
      mostrar({ tipo: 'error', texto: textoDeFalla(err) });
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Agregar remedio' }} />
      <Titulo>Nuevo remedio</Titulo>
      <Campo etiqueta="Nombre del remedio" value={nombre} onChangeText={setNombre} error={errores.nombre} />
      <Campo etiqueta="Dosis indicada por el médico (opcional)" value={dosis} onChangeText={setDosis} placeholder="Ej.: 10 mg" />
      <Parrafo>Horarios (todos los días)</Parrafo>
      {horarios.map((h, i) => (
        <View key={i} style={{ gap: 8 }}>
          <CampoFechaHora etiqueta={`Horario ${i + 1}`} valor={h} onChange={setHora(i)} placeholder="08:00" />
          {horarios.length > 1 ? (
            <Boton titulo="Quitar este horario" variante="peligro" onPress={() => setHorarios((hs) => hs.filter((_, j) => j !== i))} />
          ) : null}
        </View>
      ))}
      <Mensaje>{errores.horarios}</Mensaje>
      {horarios.length < 6 ? <Boton titulo="Agregar otro horario" variante="secundario" onPress={() => setHorarios((hs) => [...hs, ''])} /> : null}
      <Opciones
        etiqueta="¿Por cuánto tiempo?"
        valor={duracion}
        onChange={setDuracion}
        opciones={[{ valor: 'sin_fin', etiqueta: 'Sin fecha de fin' }, { valor: 'temporal', etiqueta: 'Por un tiempo' }]}
      />
      {temporal ? (
        <View style={{ gap: 8 }}>
          <Campo
            etiqueta="¿Cuántos?"
            value={cantidad}
            onChangeText={(v) => setCantidad(v.replace(/\D/g, '').slice(0, 3))}
            keyboardType="number-pad"
            placeholder="Ej.: 14"
            error={errores.duracion}
          />
          <Opciones
            etiqueta="Días o semanas"
            valor={unidad}
            onChange={setUnidad}
            opciones={[{ valor: 'dias', etiqueta: 'Días' }, { valor: 'semanas', etiqueta: 'Semanas' }]}
          />
          {fechas.fecha_fin ? (
            <Parrafo>Empieza hoy. Última toma: {fechaLarga(fechas.fecha_fin)}.</Parrafo>
          ) : null}
        </View>
      ) : null}
      <Mensaje>{error}</Mensaje>
      <Boton titulo="Guardar" onPress={guardar} cargando={guardando} />
    </Pantalla>
  );
}
