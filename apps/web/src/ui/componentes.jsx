// Componentes base accesibles del panel (etiquetas, foco visible, mensajes anunciados)
import { useId } from 'react';

export function Boton({ children, variante = 'primario', cargando = false, disabled, ...props }) {
  return (
    <button
      type="button"
      className={`boton boton-${variante}`}
      disabled={disabled || cargando}
      aria-busy={cargando || undefined}
      {...props}
    >
      {cargando ? 'Un momento…' : children}
    </button>
  );
}

export function Campo({ etiqueta, error, ...props }) {
  const id = useId();
  const idError = `${id}-error`;
  return (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={error ? idError : undefined} {...props} />
      {error ? <p id={idError} className="campo-error">{error}</p> : null}
    </div>
  );
}

export function Mensaje({ tipo = 'error', children }) {
  if (!children) return null;
  return <p role={tipo === 'error' ? 'alert' : 'status'} className={`mensaje mensaje-${tipo}`}>{children}</p>;
}

// Una opción entre pocas (radio buttons con aspecto de botones)
export function Opciones({ etiqueta, opciones, valor, onChange, nombre }) {
  return (
    <fieldset className="opciones">
      <legend>{etiqueta}</legend>
      {opciones.map((o) => (
        <label key={o.valor} className={valor === o.valor ? 'opcion activa' : 'opcion'}>
          <input type="radio" name={nombre} value={o.valor} checked={valor === o.valor} onChange={() => onChange(o.valor)} />
          {o.etiqueta}
        </label>
      ))}
    </fieldset>
  );
}
