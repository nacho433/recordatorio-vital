// Conversación de voz con los adaptadores reales y el motor de sync.
// La métrica de uso se conecta en la etapa 5.3 (cola local + servicio voice).
import { motor } from '../sync';
import { tts, stt } from './adaptadores';
import { createConversacion } from './conversacion';

export function crearConversacionReal({ registrarMetrica } = {}) {
  return createConversacion({
    tts,
    stt,
    confirmar: (instanciaId, canal) => motor.confirmar(instanciaId, canal),
    registrarMetrica,
  });
}
