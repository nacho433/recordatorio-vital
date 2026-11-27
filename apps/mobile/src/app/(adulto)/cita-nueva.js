// Alta básica de una cita, estudio o análisis
import { useState } from 'react';
import { router, Stack } from 'expo-router';
import { useAuth } from '@rv/client/react';
import { endpoints } from '../../services';
import { motor } from '../../sync';
import { mensajeDeError, fechaHoraLocalAISO, validarCita } from '@rv/client';
import { textoDeFalla, useAviso } from '../../ui/aviso';
import { Boton, Campo, CampoFechaHora, Mensaje, Opciones, Pantalla, Titulo } from '../../ui/components';

export default function CitaNueva() {
  const { user } = useAuth();
  const { mostrar } = useAviso();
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
      mostrar({ tipo: 'exito', texto: 'Cita agendada' });
      // Se trae ya del servidor (sin esperar): "Hoy" la muestra y su aviso queda programado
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
      <CampoFechaHora modo="date" etiqueta="Fecha" valor={form.fecha} onChange={set('fecha')} placeholder="2026-10-20" error={errores.fecha} />
      <CampoFechaHora etiqueta="Hora" valor={form.hora} onChange={set('hora')} placeholder="10:30" error={errores.hora} />
      <Mensaje>{error}</Mensaje>
      <Boton titulo="Guardar" onPress={guardar} cargando={guardando} />
    </Pantalla>
  );
}
