// Carga manual de presión (Fase 6R.1b, regla 7.5): la persona se mide con su
// tensiómetro de brazalete y carga los números que muestra.
//
// Regla 7.1: la pantalla NUNCA juzga el valor (ni "alta", ni "normal", ni
// colores de riesgo). Solo pide revisar un número que no se puede medir, y
// antes de guardar muestra lo que se va a guardar para evitar errores de tipeo.
// Presentación pura: guardar llega por props (el motor lo encola offline).
// onGuardar(form, { corrigio }): corrigio indica si se usó "Corregir" en la
// confirmación (lo usa la instrumentación del piloto).
import { useState } from 'react';
import { View } from 'react-native';
import { validarLecturaManual } from '@rv/client';
import { Boton, Campo, Mensaje, Parrafo, Titulo } from '../ui/components';

const VACIO = { sistolica: '', diastolica: '', frecuencia_cardiaca: '' };

function resumen({ sistolica, diastolica, frecuencia_cardiaca }) {
  const pulso = frecuencia_cardiaca.trim() ? `, pulso ${frecuencia_cardiaca.trim()}` : '';
  return `máxima ${sistolica.trim()}, mínima ${diastolica.trim()}${pulso}`;
}

export function FormularioPresion({ onGuardar, onVolver }) {
  const [form, setForm] = useState(VACIO);
  const [errores, setErrores] = useState({});
  const [paso, setPaso] = useState('cargar'); // cargar → confirmar → guardada
  const [guardando, setGuardando] = useState(false);
  const [corrigio, setCorrigio] = useState(false);
  const cambiar = (campo) => (texto) => setForm((f) => ({ ...f, [campo]: texto }));

  function revisar() {
    const e = validarLecturaManual(form);
    setErrores(e);
    if (!Object.keys(e).length) setPaso('confirmar');
  }

  async function guardar() {
    setGuardando(true);
    try {
      const r = await onGuardar(form, { corrigio });
      if (r?.errores) {
        setErrores(r.errores);
        setPaso('cargar');
      } else {
        setPaso('guardada');
      }
    } finally {
      setGuardando(false);
    }
  }

  if (paso === 'guardada') {
    return (
      <View style={{ gap: 16 }}>
        <Titulo>Mi presión</Titulo>
        <Mensaje tipo="ok">Listo, quedó guardada. Si no hay conexión, se envía sola cuando vuelva.</Mensaje>
        <Boton titulo="Volver a Hoy" onPress={onVolver} />
      </View>
    );
  }

  if (paso === 'confirmar') {
    return (
      <View style={{ gap: 16 }}>
        <Titulo>Mi presión</Titulo>
        <Parrafo>Vas a guardar: {resumen(form)}. ¿Está bien?</Parrafo>
        <Boton titulo="Sí, guardar" variante="exito" cargando={guardando} onPress={guardar} />
        <Boton titulo="Corregir" variante="secundario" onPress={() => { setCorrigio(true); setPaso('cargar'); }} />
      </View>
    );
  }

  return (
    <View style={{ gap: 16 }}>
      <Titulo>Mi presión</Titulo>
      <Parrafo>Medite con tu tensiómetro y cargá los números que muestra.</Parrafo>
      <Campo etiqueta="Máxima" value={form.sistolica} onChangeText={cambiar('sistolica')}
        keyboardType="number-pad" maxLength={3} error={errores.sistolica} />
      <Campo etiqueta="Mínima" value={form.diastolica} onChangeText={cambiar('diastolica')}
        keyboardType="number-pad" maxLength={3} error={errores.diastolica} />
      <Campo etiqueta="Pulso (opcional)" value={form.frecuencia_cardiaca} onChangeText={cambiar('frecuencia_cardiaca')}
        keyboardType="number-pad" maxLength={3} error={errores.frecuencia_cardiaca} />
      <Boton titulo="Seguir" onPress={revisar} />
    </View>
  );
}
