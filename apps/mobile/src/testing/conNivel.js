// Envuelve un elemento para renderizarlo en un nivel de accesibilidad (tests).
import { TemaProvider } from '../ui/tema';

export function conNivel(nivel, ui) {
  return <TemaProvider nivel={nivel}>{ui}</TemaProvider>;
}
