// Alta y edición de una cita, estudio o análisis (requiere gestion_completa)
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { CATEGORIAS_CITA, citaDesdeFormulario, formularioDeCita, mensajeDeError } from '@rv/client';
import { useAuth } from '@rv/client/react';
import { useEndpoints } from '../servicios-contexto';
import { useDatos } from '../useDatos';
import { buscarVinculo, puedeGestionar } from '../usarVinculo';
import { Boton, Campo, Mensaje, Opciones } from '../ui/componentes';
import { SinPermiso } from './SinPermiso';

export function FormCita() {
  const { id: adultoId, citaId } = useParams();
  const esNueva = !citaId;
  const { user } = useAuth();
  const endpoints = useEndpoints();
  const navigate = useNavigate();
  const { datos, error: errorCarga, cargando } = useDatos(async () => {
    const rel = await buscarVinculo(endpoints, user.id, adultoId);
    if (!puedeGestionar(rel)) return { rel };
    const cita = esNueva ? null : (await endpoints.appointments(adultoId)).find((c) => c.id === citaId);
    return { rel, cita };
  }, [endpoints, user.id, adultoId, citaId]);

  const [form, setForm] = useState(null);
  const [errores, setErrores] = useState({});
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (datos && puedeGestionar(datos.rel)) setForm(formularioDeCita(datos.cita));
  }, [datos]);

  if (cargando && !datos) return <p role="status">Cargando…</p>;
  if (errorCarga) return <Mensaje>{errorCarga}</Mensaje>;
  if (!puedeGestionar(datos?.rel)) return <SinPermiso adultoId={adultoId} />;
  if (!esNueva && !datos.cita) return <Mensaje>Esa cita no existe.</Mensaje>;
  if (!form) return null;

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function guardar(e) {
    e.preventDefault();
    const { errores: v, datos: cuerpo } = citaDesdeFormulario(form);
    setErrores(v);
    if (!cuerpo) return;
    setGuardando(true);
    setError(null);
    try {
      if (esNueva) await endpoints.createAppointment(adultoId, cuerpo);
      else await endpoints.updateAppointment(adultoId, citaId, cuerpo);
      navigate(`/personas/${adultoId}`);
    } catch (err) {
      setError(mensajeDeError(err));
      setGuardando(false);
    }
  }

  return (
    <>
      <p><Link to={`/personas/${adultoId}`}>← {datos.rel.adulto_mayor_nombre}</Link></p>
      <h1>{esNueva ? 'Agregar cita' : 'Editar cita'}</h1>
      <form onSubmit={guardar} className="formulario" noValidate>
        <Opciones
          etiqueta="Tipo"
          nombre="categoria"
          valor={form.categoria}
          onChange={(v) => setForm((f) => ({ ...f, categoria: v }))}
          opciones={Object.entries(CATEGORIAS_CITA).map(([valor, etiqueta]) => ({ valor, etiqueta }))}
        />
        <Campo etiqueta="¿De qué es?" value={form.titulo} onChange={set('titulo')} error={errores.titulo} placeholder="Ej.: Cardiólogo" />
        <Campo etiqueta="Profesional o especialidad (opcional)" value={form.profesional_especialidad} onChange={set('profesional_especialidad')} />
        <Campo etiqueta="Lugar (opcional)" value={form.lugar} onChange={set('lugar')} />
        <div className="fila-campos">
          <Campo etiqueta="Fecha" type="date" value={form.fecha} onChange={set('fecha')} error={errores.fecha} />
          <Campo etiqueta="Hora" type="time" value={form.hora} onChange={set('hora')} />
        </div>
        <Campo etiqueta="Notas (opcional)" value={form.notas} onChange={set('notas')} placeholder="Ej.: ir en ayunas" />
        <p className="suave">Se avisa 24 horas y 2 horas antes.</p>
        <Mensaje>{error}</Mensaje>
        <Boton type="submit" cargando={guardando}>Guardar</Boton>
      </form>
    </>
  );
}
