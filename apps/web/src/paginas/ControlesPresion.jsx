// Controles de presión en el panel (Fase 6R.6b): cuándo recordarle a la persona
// que se mida, y si se midió.
// - La frecuencia la indica el médico: el formulario NO trae una por defecto y
//   el panel nunca la sugiere (regla 7.1). Configurar requiere gestion_completa;
//   con permiso de lectura solo se ve.
// - El historial distingue la medición con registro (automatico) del
//   autorreporte "con otro equipo" (toque/voz, sin registro): en el piloto solo
//   la primera cuenta como medición con dato (A3). Sin colores de riesgo.
// - Si no se midió, el panel lo muestra, pero nadie recibe un aviso (D8).
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  DIAS_SEMANA, controlDesdeFormulario, describirControl, estadoDeMedicion, formularioDeControl, mensajeDeError,
} from '@rv/client';
import { useAuth } from '@rv/client/react';
import { useEndpoints } from '../servicios-contexto';
import { useDatos } from '../useDatos';
import { buscarVinculo, puedeGestionar } from '../usarVinculo';
import { fechaHora } from '../formato';
import { Boton, Campo, Mensaje } from '../ui/componentes';
import { SinPermiso } from './SinPermiso';

export const DIAS_HISTORIAL = 14;

// Quién configuró el control, en lenguaje simple
export function quienConfiguro(control, { adultoId, adultoNombre, yoId }) {
  if (control.creado_por === yoId) return 'vos';
  if (control.creado_por === adultoId) return adultoNombre;
  return 'otro acompañante';
}

export function SeccionControles({ controles, historial, rel, yoId, onBaja }) {
  const gestiona = puedeGestionar(rel);
  const adultoId = rel.adulto_mayor_id;
  return (
    <section aria-labelledby="titulo-controles" className="tarjeta">
      <h2 id="titulo-controles">Controles de presión</h2>
      <p className="suave">Recordatorios para que {rel.adulto_mayor_nombre} se tome la presión. La frecuencia la indica el médico.</p>
      {controles.length === 0 ? <p>No hay controles de presión configurados.</p> : (
        <ul className="lista">
          {controles.map((c) => (
            <li key={c.id}>
              <strong>{describirControl(c)}</strong>
              {' · '}desde el {c.fecha_inicio.split('-').reverse().join('/')}
              {' · '}configurado por {quienConfiguro(c, { adultoId, adultoNombre: rel.adulto_mayor_nombre, yoId })}
              {gestiona ? (
                <span className="acciones">
                  {' '}<Link to={`/personas/${adultoId}/salud/controles/${c.id}`}>Editar</Link>
                  {' '}<Boton variante="peligro" onClick={() => onBaja(c)}>Dar de baja</Boton>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {gestiona ? <p><Link to={`/personas/${adultoId}/salud/controles/nuevo`}>Agregar un control de presión</Link></p> : null}

      <h3>¿Se midió? (últimos {DIAS_HISTORIAL} días)</h3>
      {historial.length === 0 ? <p>Todavía no hubo controles en este período.</p> : (
        <table className="tabla">
          <caption className="solo-lector">Controles de presión de los últimos {DIAS_HISTORIAL} días</caption>
          <thead><tr><th scope="col">Cuándo</th><th scope="col">Resultado</th></tr></thead>
          <tbody>
            {historial.map((i) => (
              <tr key={i.id}><td>{fechaHora(i.programado_para)}</td><td>{estadoDeMedicion(i)}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="suave">"Con registro": hay una medición de presión guardada (tensiómetro o reloj). "Sin registro": la persona indicó que se midió con otro equipo.</p>
    </section>
  );
}

const hoyLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
// Lunes primero, como el formulario de remedios (0 = domingo, convención del backend)
const DIAS_FORM = [1, 2, 3, 4, 5, 6, 0];

export function FormControlPresion() {
  const { id: adultoId, controlId } = useParams();
  const esNuevo = !controlId;
  const { user } = useAuth();
  const endpoints = useEndpoints();
  const navigate = useNavigate();
  const { datos, error: errorCarga, cargando } = useDatos(async () => {
    const rel = await buscarVinculo(endpoints, user.id, adultoId);
    if (!puedeGestionar(rel)) return { rel };
    const control = esNuevo ? null : (await endpoints.controlesPresion(adultoId)).find((c) => c.id === controlId);
    return { rel, control };
  }, [endpoints, user.id, adultoId, controlId]);

  const [form, setForm] = useState(null);
  const [errores, setErrores] = useState({});
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!datos || !puedeGestionar(datos.rel)) return;
    const inicial = formularioDeControl(datos.control);
    // La fecha de inicio arranca en hoy por comodidad; la frecuencia, vacía (regla 7.1)
    setForm(esNuevo ? { ...inicial, fecha_inicio: hoyLocal() } : inicial);
  }, [datos, esNuevo]);

  if (cargando && !datos) return <p role="status">Cargando…</p>;
  if (errorCarga) return <Mensaje>{errorCarga}</Mensaje>;
  if (!puedeGestionar(datos?.rel)) return <SinPermiso adultoId={adultoId} />;
  if (!esNuevo && !datos.control) return <Mensaje>Ese control no existe o fue dado de baja.</Mensaje>;
  if (!form) return null;

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const alternarDia = (d) => setForm((f) => ({
    ...f, dias_semana: f.dias_semana.includes(d) ? f.dias_semana.filter((x) => x !== d) : [...f.dias_semana, d],
  }));

  async function guardar(e) {
    e.preventDefault();
    const { errores: v, datos: cuerpo } = controlDesdeFormulario(form);
    setErrores(v);
    if (!cuerpo) return;
    setGuardando(true);
    setError(null);
    try {
      if (esNuevo) await endpoints.crearControlPresion(adultoId, cuerpo);
      else await endpoints.actualizarControlPresion(adultoId, controlId, cuerpo);
      navigate(`/personas/${adultoId}/salud`);
    } catch (err) {
      setError(mensajeDeError(err));
      setGuardando(false);
    }
  }

  return (
    <>
      <p><Link to={`/personas/${adultoId}/salud`}>← Salud de {datos.rel.adulto_mayor_nombre}</Link></p>
      <h1>{esNuevo ? 'Agregar control de presión' : 'Editar control de presión'}</h1>
      <form onSubmit={guardar} className="formulario" noValidate>
        <p>La frecuencia la indica el médico. Cargá la que te indicó.</p>
        <Campo etiqueta="Hora" type="time" value={form.hora} onChange={set('hora')} error={errores.hora} />
        <fieldset>
          <legend>Frecuencia</legend>
          <label className="dia">
            <input type="radio" name="frecuencia" checked={form.frecuencia_tipo === 'cada_n_dias'} onChange={() => setForm((f) => ({ ...f, frecuencia_tipo: 'cada_n_dias' }))} />
            Cada cierta cantidad de días
          </label>
          <label className="dia">
            <input type="radio" name="frecuencia" checked={form.frecuencia_tipo === 'dias_semana'} onChange={() => setForm((f) => ({ ...f, frecuencia_tipo: 'dias_semana' }))} />
            Algunos días de la semana
          </label>
          <Mensaje>{errores.frecuencia_tipo}</Mensaje>
        </fieldset>
        {form.frecuencia_tipo === 'cada_n_dias' ? (
          <Campo
            etiqueta="Cada cuántos días (1 = todos los días)" type="number" min="1" max="365" inputMode="numeric"
            value={form.cada_n_dias} onChange={set('cada_n_dias')} error={errores.cada_n_dias}
          />
        ) : null}
        {form.frecuencia_tipo === 'dias_semana' ? (
          <>
            <div className="dias" role="group" aria-label="Días de la semana">
              {DIAS_FORM.map((d) => (
                <label key={d} className="dia">
                  <input type="checkbox" checked={form.dias_semana.includes(d)} onChange={() => alternarDia(d)} />
                  {DIAS_SEMANA[d]}
                </label>
              ))}
            </div>
            <Mensaje>{errores.dias_semana}</Mensaje>
          </>
        ) : null}
        <Campo etiqueta="Desde" type="date" value={form.fecha_inicio} onChange={set('fecha_inicio')} error={errores.fecha_inicio} />
        <p className="suave">El teléfono de la persona toma los cambios en su próxima sincronización. Si no se mide, no se avisa a nadie: el resultado se ve acá.</p>
        <Mensaje>{error}</Mensaje>
        <Boton type="submit" cargando={guardando}>Guardar</Boton>
      </form>
    </>
  );
}
