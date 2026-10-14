// Alta y edición de un remedio de una persona acompañada (requiere gestion_completa).
// Se registra lo que indicó el médico: el panel no sugiere ni valida dosis (regla 7.1).
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { formularioDeMedicamento, medicamentoDesdeFormulario, mensajeDeError } from '@rv/client';
import { useAuth } from '@rv/client/react';
import { useEndpoints } from '../servicios-contexto';
import { useDatos } from '../useDatos';
import { buscarVinculo, puedeGestionar } from '../usarVinculo';
import { Boton, Campo, Mensaje } from '../ui/componentes';
import { SinPermiso } from './SinPermiso';

const DIAS = [[1, 'Lun'], [2, 'Mar'], [3, 'Mié'], [4, 'Jue'], [5, 'Vie'], [6, 'Sáb'], [0, 'Dom']];

function Horario({ indice, horario, onChange, onQuitar }) {
  const alternar = (d) => onChange({
    ...horario,
    dias_semana: horario.dias_semana.includes(d) ? horario.dias_semana.filter((x) => x !== d) : [...horario.dias_semana, d],
  });
  return (
    <fieldset className="horario">
      <legend>Horario {indice + 1}</legend>
      <Campo etiqueta="Hora" type="time" value={horario.hora} onChange={(e) => onChange({ ...horario, hora: e.target.value })} />
      <div className="dias" role="group" aria-label={`Días del horario ${indice + 1}`}>
        {DIAS.map(([d, nombre]) => (
          <label key={d} className="dia">
            <input type="checkbox" checked={horario.dias_semana.includes(d)} onChange={() => alternar(d)} />
            {nombre}
          </label>
        ))}
      </div>
      {onQuitar ? <Boton variante="peligro" onClick={onQuitar}>Quitar este horario</Boton> : null}
    </fieldset>
  );
}

export function FormRemedio() {
  const { id: adultoId, medId } = useParams();
  const esNuevo = !medId;
  const { user } = useAuth();
  const endpoints = useEndpoints();
  const navigate = useNavigate();
  const { datos, error: errorCarga, cargando } = useDatos(async () => {
    const rel = await buscarVinculo(endpoints, user.id, adultoId);
    if (!puedeGestionar(rel)) return { rel };
    const remedio = esNuevo ? null : (await endpoints.medications(adultoId)).find((m) => m.id === medId);
    return { rel, remedio };
  }, [endpoints, user.id, adultoId, medId]);

  const [form, setForm] = useState(null);
  const [errores, setErrores] = useState({});
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (datos && puedeGestionar(datos.rel)) setForm(formularioDeMedicamento(datos.remedio));
  }, [datos]);

  if (cargando && !datos) return <p role="status">Cargando…</p>;
  if (errorCarga) return <Mensaje>{errorCarga}</Mensaje>;
  if (!puedeGestionar(datos?.rel)) return <SinPermiso adultoId={adultoId} />;
  if (!esNuevo && !datos.remedio) return <Mensaje>Ese remedio no existe o fue dado de baja.</Mensaje>;
  if (!form) return null;

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setHorario = (i) => (h) => setForm((f) => ({ ...f, horarios: f.horarios.map((x, j) => (j === i ? h : x)) }));

  async function guardar(e) {
    e.preventDefault();
    const { errores: v, datos: cuerpo } = medicamentoDesdeFormulario(form);
    setErrores(v);
    if (!cuerpo) return;
    setGuardando(true);
    setError(null);
    try {
      if (esNuevo) await endpoints.createMedication(adultoId, cuerpo);
      else await endpoints.updateMedication(adultoId, medId, cuerpo);
      navigate(`/personas/${adultoId}`);
    } catch (err) {
      setError(mensajeDeError(err));
      setGuardando(false);
    }
  }

  return (
    <>
      <p><Link to={`/personas/${adultoId}`}>← {datos.rel.adulto_mayor_nombre}</Link></p>
      <h1>{esNuevo ? 'Agregar remedio' : 'Editar remedio'}</h1>
      <form onSubmit={guardar} className="formulario" noValidate>
        <Campo etiqueta="Nombre del remedio" value={form.nombre} onChange={set('nombre')} error={errores.nombre} />
        <Campo etiqueta="Dosis indicada por el médico (opcional)" value={form.dosis} onChange={set('dosis')} placeholder="Ej.: 10 mg" />
        <Campo etiqueta="Indicaciones (opcional)" value={form.instrucciones} onChange={set('instrucciones')} placeholder="Ej.: con el desayuno" />
        <div className="fila-campos">
          <Campo etiqueta="Desde (opcional)" type="date" value={form.fecha_inicio} onChange={set('fecha_inicio')} />
          <Campo etiqueta="Hasta (opcional)" type="date" value={form.fecha_fin} onChange={set('fecha_fin')} error={errores.fecha_fin} />
        </div>
        {form.horarios.map((h, i) => (
          <Horario
            key={i}
            indice={i}
            horario={h}
            onChange={setHorario(i)}
            onQuitar={form.horarios.length > 1 ? () => setForm((f) => ({ ...f, horarios: f.horarios.filter((_, j) => j !== i) })) : null}
          />
        ))}
        <Mensaje>{errores.horarios}</Mensaje>
        {form.horarios.length < 12 ? (
          <Boton variante="secundario" onClick={() => setForm((f) => ({ ...f, horarios: [...f.horarios, { hora: '', dias_semana: [0, 1, 2, 3, 4, 5, 6] }] }))}>
            Agregar otro horario
          </Boton>
        ) : null}
        <p className="suave">El teléfono de la persona toma los cambios en su próxima sincronización.</p>
        <Mensaje>{error}</Mensaje>
        <Boton type="submit" cargando={guardando}>Guardar</Boton>
      </form>
    </>
  );
}
