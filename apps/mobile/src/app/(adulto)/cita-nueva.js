// Alta básica de una cita, estudio o análisis
import { useState } from 'react';
import { router, Stack } from 'expo-router';
import { useAuth } from '../../auth/AuthContext';
import { endpoints } from '../../services';
import { mensajeDeError } from '../../errores';
import { fechaHoraLocalAISO, validarCita } from '../../validaciones';
import { Boton, Campo, Mensaje, Opciones, Pantalla, Titulo } from '../../ui/components';

export default function CitaNueva() {
  const { user } = useAuth();
  const [form, setForm] = useState({ categoria: 'consulta', titulo: '', lugar: '', fecha: '', hora: '' });
  const [errores, setErrores] = useState({});
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  async function guardar() {
    const e = validarCita(form);
    setErrores(e);
    if (Object.keys(e).length) return;
    setGuardando(true);
    setError(null);
    try {
      await endpoints.createAppointment(user.id, {
        categoria: form.categoria,
        titulo: form.titulo.trim(),
        ...(form.lugar.trim() && { lugar: form.lugar.trim() }),
        fecha_hora: fechaHoraLocalAISO(form.fecha, form.hora),
      });
      router.back();
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Pantalla>
      <Stack.Screen options={{ title: 'Agregar cita' }} />
      <Titulo>Nueva cita</Titulo>
      <Opciones
        etiqueta="Tipo"
        valor={form.categoria}
        onChange={set('categoria')}
        opciones={[
          { valor: 'consulta', etiqueta: 'Consulta' },
          { valor: 'estudio', etiqueta: 'Estudio' },
          { valor: 'analisis', etiqueta: 'Análisis' },
        ]}
      />
      <Campo etiqueta="¿De qué es?" value={form.titulo} onChangeText={set('titulo')} error={errores.titulo} placeholder="Ej.: Cardiólogo" />
      <Campo etiqueta="Lugar (opcional)" value={form.lugar} onChangeText={set('lugar')} />
      <Campo etiqueta="Fecha" value={form.fecha} onChangeText={set('fecha')} placeholder="2026-10-20" error={errores.fecha} keyboardType="numbers-and-punctuation" />
      <Campo etiqueta="Hora" value={form.hora} onChangeText={set('hora')} placeholder="10:30" keyboardType="numbers-and-punctuation" />
      <Mensaje>{error}</Mensaje>
      <Boton titulo="Guardar" onPress={guardar} cargando={guardando} />
    </Pantalla>
  );
}
