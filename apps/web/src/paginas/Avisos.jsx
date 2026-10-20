// Cómo y cuándo se avisa: reglas de escalamiento de una persona.
// Opera sobre notifications.escalation_rules (Fase 2.5): id, user_id, condicion,
// demora_minutos, accion. El formulario edita exactamente condicion,
// demora_minutos y accion; id y user_id los fija el servidor.
// Las reglas del sistema (user_id NULL) se muestran pero no se editan.
import { useId, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  ACCIONES_REGLA, CONDICIONES_REGLA, MAX_DEMORA_MINUTOS, mensajeDeError, reglaDesdeFormulario,
} from '@rv/client';
import { useAuth } from '@rv/client/react';
import { useEndpoints } from '../servicios-contexto';
import { useDatos } from '../useDatos';
import { buscarVinculo, puedeGestionar } from '../usarVinculo';
import { Boton, Campo, Mensaje } from '../ui/componentes';

// Textos para mostrar también las reglas del sistema (incluye caídas)
const CONDICIONES_TODAS = {
  ...CONDICIONES_REGLA,
  caida_detectada: 'Se detecta una posible caída',
  // Fase 7.4: regla del sistema (no editable); aviso amable solo a la persona
  riesgo_adherencia: 'Es probable que olvide una toma (recordatorio previo)',
  // Fase 7.5: regla del sistema (no editable); persona y acompañantes
  tendencia_pa_riesgo: 'Cambio sostenido en las mediciones de presión del reloj',
};

const describirDemora = (min) => (min === 0 ? 'enseguida' : `después de ${min} minutos`);

function CampoSelect({ etiqueta, valor, onChange, opciones, error }) {
  const id = useId();
  return (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      <select id={id} value={valor} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined}>
        <option value="">Elegí una opción</option>
        {Object.entries(opciones).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
      {error ? <p className="campo-error">{error}</p> : null}
    </div>
  );
}

const VACIA = { condicion: '', demora_minutos: '0', accion: '' };

function FormRegla({ inicial = VACIA, onGuardar, onCancelar, textoBoton }) {
  const [form, setForm] = useState(inicial);
  const [errores, setErrores] = useState({});
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);

  async function guardar(e) {
    e.preventDefault();
    const { errores: v, datos } = reglaDesdeFormulario(form);
    setErrores(v);
    if (!datos) return;
    setGuardando(true);
    setError(null);
    try {
      await onGuardar(datos);
      setForm(VACIA);
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form onSubmit={guardar} className="formulario" noValidate>
      <CampoSelect etiqueta="Cuándo" valor={form.condicion} opciones={CONDICIONES_REGLA} error={errores.condicion}
        onChange={(v) => setForm((f) => ({ ...f, condicion: v }))} />
      <CampoSelect etiqueta="A quién avisar" valor={form.accion} opciones={ACCIONES_REGLA} error={errores.accion}
        onChange={(v) => setForm((f) => ({ ...f, accion: v }))} />
      <Campo etiqueta="Esperar (minutos, 0 = enseguida)" type="number" min="0" max={MAX_DEMORA_MINUTOS} step="1"
        value={form.demora_minutos} onChange={(e) => setForm((f) => ({ ...f, demora_minutos: e.target.value }))}
        error={errores.demora_minutos} />
      <Mensaje>{error}</Mensaje>
      <div className="acciones">
        <Boton type="submit" cargando={guardando}>{textoBoton}</Boton>
        {onCancelar ? <Boton variante="secundario" onClick={onCancelar}>Cancelar</Boton> : null}
      </div>
    </form>
  );
}

function FilaRegla({ regla, editable, onEditar, onBorrar, nota }) {
  return (
    <li className={nota ? 'regla reemplazada' : 'regla'}>
      <span>
        <strong>{CONDICIONES_TODAS[regla.condicion] ?? regla.condicion}</strong>
        {' → '}{ACCIONES_REGLA[regla.accion] ?? regla.accion}, {describirDemora(regla.demora_minutos)}
        {nota ? <span className="suave"> ({nota})</span> : null}
      </span>
      {editable ? (
        <span className="acciones">
          <Boton variante="secundario" onClick={onEditar}>Editar</Boton>
          <Boton variante="peligro" onClick={onBorrar}>Borrar</Boton>
        </span>
      ) : null}
    </li>
  );
}

export function Avisos() {
  const { id: adultoId } = useParams();
  const { user } = useAuth();
  const endpoints = useEndpoints();
  const [editando, setEditando] = useState(null);
  const [error, setError] = useState(null);
  const { datos, error: errorCarga, cargando, recargar } = useDatos(async () => {
    const rel = await buscarVinculo(endpoints, user.id, adultoId);
    if (!rel) return { rel };
    return { rel, ...(await endpoints.escalationRules(adultoId)) };
  }, [endpoints, user.id, adultoId]);

  if (cargando && !datos) return <p role="status">Cargando…</p>;
  if (errorCarga) return <Mensaje>{errorCarga}</Mensaje>;
  if (!datos?.rel) return <Mensaje>No tenés acceso a esta persona.</Mensaje>;

  const { rel, propias, globales } = datos;
  const gestiona = puedeGestionar(rel);
  const condicionesPropias = new Set(propias.map((r) => r.condicion));

  async function borrar(regla) {
    if (!window.confirm('¿Borrar esta regla?')) return;
    try {
      await endpoints.deleteEscalationRule(adultoId, regla.id);
      await recargar();
    } catch (err) {
      setError(mensajeDeError(err));
    }
  }

  return (
    <>
      <p><Link to={`/personas/${adultoId}`}>← {rel.adulto_mayor_nombre}</Link></p>
      <h1>Avisos de {rel.adulto_mayor_nombre}</h1>
      <p className="suave">
        Si agregás reglas para una situación, reemplazan a las del sistema para esa situación.
        Cada regla es un paso: se avisa en orden según la espera.
      </p>
      <Mensaje>{error}</Mensaje>

      <section aria-labelledby="titulo-propias" className="tarjeta">
        <h2 id="titulo-propias">Reglas propias</h2>
        {propias.length === 0 ? <p>No tiene reglas propias: se usan las del sistema.</p> : (
          <ul className="lista">
            {propias.map((r) => (editando === r.id ? (
              <li key={r.id}>
                <FormRegla
                  inicial={{ condicion: r.condicion, demora_minutos: String(r.demora_minutos), accion: r.accion }}
                  textoBoton="Guardar cambios"
                  onCancelar={() => setEditando(null)}
                  onGuardar={async (d) => { await endpoints.updateEscalationRule(adultoId, r.id, d); setEditando(null); await recargar(); }}
                />
              </li>
            ) : (
              <FilaRegla key={r.id} regla={r} editable={gestiona} onEditar={() => setEditando(r.id)} onBorrar={() => borrar(r)} />
            )))}
          </ul>
        )}
        {gestiona && editando === null ? (
          <>
            <h3>Agregar una regla</h3>
            <FormRegla textoBoton="Agregar regla" onGuardar={async (d) => { await endpoints.createEscalationRule(adultoId, d); await recargar(); }} />
          </>
        ) : null}
        {!gestiona ? <p className="suave">Con tu permiso podés ver las reglas, pero no cambiarlas.</p> : null}
      </section>

      <section aria-labelledby="titulo-sistema" className="tarjeta">
        <h2 id="titulo-sistema">Reglas del sistema</h2>
        <p className="suave">Se aplican cuando no hay reglas propias para esa situación. Las posibles caídas siempre avisan enseguida a quienes acompañan.</p>
        <ul className="lista">
          {globales.map((r) => (
            <FilaRegla
              key={r.id}
              regla={r}
              editable={false}
              nota={condicionesPropias.has(r.condicion) ? 'reemplazada por reglas propias' : null}
            />
          ))}
        </ul>
      </section>
    </>
  );
}
