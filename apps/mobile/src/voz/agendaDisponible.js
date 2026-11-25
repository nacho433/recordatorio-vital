// ¿Se ofrece "Agendar con la voz" en "Hoy"? (5b). Con el español sin descargar
// también: la pantalla ofrece descargarlo. Si no hay reconocimiento en el
// teléfono (Android < 13, iOS), el botón no aparece y quedan los formularios.
import { stt } from './adaptadores';

export async function agendaPorVozDisponible() {
  try {
    const d = await stt.disponibilidad();
    return d.disponible || d.motivo === 'idioma_no_descargado';
  } catch {
    return false;
  }
}
