// Conversación de voz con los adaptadores reales y el motor de sync.
// La métrica de cada conversación (solo metadatos) entra en la cola local y
// se sube al servicio voice cuando haya red.
import { motor } from '../sync';
import { tts, stt } from './adaptadores';
import { createConversacion } from './conversacion';
import { createAgendaPorVoz } from './agendaPorVoz';
import { endpoints } from '../services';
import { crearGuardadoAgenda } from './guardarAgenda';

export function crearConversacionReal() {
  return createConversacion({
    tts,
    stt,
    confirmar: (instanciaId, canal) => motor.confirmar(instanciaId, canal),
    registrarMetrica: (metrica) => motor.registrarMetricaVoz(metrica),
  });
}

// Agendar por voz (5b): guarda por el gateway y después sincroniza para que
// "Hoy" y las alarmas tengan lo nuevo
export function crearAgendaReal(userId) {
  return createAgendaPorVoz({
    tts,
    stt,
    ...crearGuardadoAgenda({ endpoints, userId, alGuardar: () => { motor.sincronizar().catch(() => {}); } }),
  });
}
