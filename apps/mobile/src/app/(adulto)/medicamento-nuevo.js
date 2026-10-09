// Alta básica de un medicamento con sus horarios.
// Se registra lo que indicó el médico: la app no sugiere ni valida dosis (regla 7.1).
import { useState } from 'react';
import { View } from 'react-native';
import { router, Stack } from 'expo-router';
import { useAuth } from '../../auth/AuthContext';
import { endpoints } from '../../services';
import { mensajeDeError } from '../../errores';
import { normalizarHora, validarMedicamento } from '../../validaciones';
import { Boton, Campo, Mensaje, Pantalla, Parrafo, Titulo } from '../../ui/components';

export default function MedicamentoNuevo() {
  const { user } = useAuth();
  const [nombre, setNombre] = useState('');
  const [dosis, setDosis] = useState('');
  const [horarios, setHorarios] = useState(['08:00']);
  const [errores, setErrores] = useState({});
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);

  const setHora = (i) => (v) => setHorarios((hs) => hs.map((h, j) => (j === i ? v : h)));

  async function guardar() {
    const e = validarMedicamento({ nombre, horarios });
    setErrores(e);
    if (Object.keys(e).length) return;
    setGuardando(true);
    setError(null);
    try {
      await endpoints.createMedication(user.id, {
        nombre: nombre.trim(),
        ...(dosis.trim() && { dosis: dosis.trim() }),
        horarios: horarios.map((h) => ({ hora: normalizarHora(h) })),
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
      <Stack.Screen options={{ title: 'Agregar remedio' }} />
      <Titulo>Nuevo remedio</Titulo>
      <Campo etiqueta="Nombre del remedio" value={nombre} onChangeText={setNombre} error={errores.nombre} />
      <Campo etiqueta="Dosis indicada por el médico (opcional)" value={dosis} onChangeText={setDosis} placeholder="Ej.: 10 mg" />
      <Parrafo>Horarios (todos los días)</Parrafo>
      {horarios.map((h, i) => (
        <View key={i} style={{ gap: 8 }}>
          <Campo etiqueta={`Horario ${i + 1}`} value={h} onChangeText={setHora(i)} placeholder="08:00" keyboardType="numbers-and-punctuation" />
          {horarios.length > 1 ? (
            <Boton titulo="Quitar este horario" variante="peligro" onPress={() => setHorarios((hs) => hs.filter((_, j) => j !== i))} />
          ) : null}
        </View>
      ))}
      <Mensaje>{errores.horarios}</Mensaje>
      {horarios.length < 6 ? <Boton titulo="Agregar otro horario" variante="secundario" onPress={() => setHorarios((hs) => [...hs, ''])} /> : null}
      <Mensaje>{error}</Mensaje>
      <Boton titulo="Guardar" onPress={guardar} cargando={guardando} />
    </Pantalla>
  );
}
