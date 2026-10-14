// Anuncios en vivo, visibles y para lector de pantalla. Una posible caída usa
// una región "assertive" (interrumpe la lectura) y queda fija hasta cerrarla.
import { Boton } from '../ui/componentes';

export function Anuncios({ normal, urgente, onCerrarUrgente }) {
  return (
    <>
      <div className="anuncio-urgente-zona" role="alert" aria-live="assertive">
        {urgente ? (
          <div className="anuncio-urgente">
            <strong>{urgente}</strong>
            <Boton variante="secundario" onClick={onCerrarUrgente}>Entendido</Boton>
          </div>
        ) : null}
      </div>
      <p className="anuncio" role="status" aria-live="polite">{normal}</p>
    </>
  );
}
