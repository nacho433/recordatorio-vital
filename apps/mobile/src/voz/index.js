// Conversación de voz con los adaptadores reales y el motor de sync.
// La métrica de cada conversación (solo metadatos) entra en la cola local y
// se sube al servicio voice cuando haya red.
import { motor } from '../sync';
import { tts, stt } from './adaptadores';
import { createConversacion } from './conversacion';

export function crearConversacionReal() {
  return createConversacion({
    tts,
    stt,
    confirmar: (instanciaId, canal) => motor.confirmar(instanciaId, canal),
    registrarMetrica: (metrica) => motor.registrarMetricaVoz(metrica),
  });
}
