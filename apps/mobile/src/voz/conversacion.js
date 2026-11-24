// Conversación de confirmación por voz (máquina de estados, sin React).
//
//   preparando → hablando → escuchando → interpretando → ┬→ confirmado
//                   ↑                                     ├→ negado
//                   └──── reintento (1 vez) ←── no_entendido ┴→ alternativa (botones)
//
// - confirmar: se confirma con canal 'voz' por la misma cola offline que el toque.
// - negar: no se confirma nada.
// - no_entendido: se vuelve a preguntar UNA vez (si fue una pregunta médica, se
//   deriva al médico, regla 7.1); después se ofrecen los botones, sin insistir.
// - Al terminar se informa una métrica (solo metadatos, nunca lo dicho).
import { interpretarRespuesta, INTENCIONES, TEXTOS_VOZ } from '@rv/client';
import { MENSAJES_NO_DISPONIBLE } from './disponibilidad';

export const MAX_INTENTOS = 2;

export function createConversacion({ tts, stt, confirmar, registrarMetrica = async () => {}, ahora = () => new Date(), timeoutMs = 8000 }) {
  let estado = { fase: 'inicial' };
  let cancelada = false;
  const oyentes = new Set();
  const set = (cambios) => {
    estado = { ...estado, ...cambios };
    oyentes.forEach((fn) => fn(estado));
  };

  async function decir(texto) {
    set({ fase: 'hablando', mensaje: texto });
    await tts.hablar(texto);
  }

  async function iniciar(fila) {
    cancelada = false;
    set({ fase: 'preparando', mensaje: null, frase: null, intento: 0 });

    const disp = await stt.disponibilidad();
    if (cancelada) return estado;
    if (!disp.disponible) {
      set({ fase: 'no_disponible', motivo: disp.motivo, idioma: disp.idioma, mensaje: MENSAJES_NO_DISPONIBLE[disp.motivo] });
      return estado;
    }
    if (!(await stt.pedirPermiso())) {
      set({ fase: 'no_disponible', motivo: 'permiso', mensaje: MENSAJES_NO_DISPONIBLE.permiso });
      return estado;
    }

    const inicio = ahora();
    let texto = TEXTOS_VOZ.pregunta(fila.titulo);
    let resultado = { intencion: INTENCIONES.NO_ENTENDIDO };
    let intento = 0;

    while (intento < MAX_INTENTOS && !cancelada) {
      intento += 1;
      set({ intento });
      await decir(texto);
      if (cancelada) break;

      set({ fase: 'escuchando', mensaje: 'Te escucho…' });
      // el español que tiene instalado ESTE teléfono (es-AR, es-US, es-ES…), no uno fijo:
      // en el A52 solo estaba es-US y pedir es-AR cortaba al instante (línea base)
      const oido = await stt.escuchar({ idioma: disp.idioma, timeoutMs });
      if (cancelada) break;
      if (oido.error) {
        const motivo = oido.error === 'permiso' ? 'permiso' : 'error';
        set({ fase: 'no_disponible', motivo, mensaje: MENSAJES_NO_DISPONIBLE[motivo] ?? TEXTOS_VOZ.alternativa });
        break;
      }

      set({ fase: 'interpretando' });
      resultado = interpretarRespuesta(oido.alternativas);
      set({ frase: resultado.frase || null });
      if (resultado.intencion !== INTENCIONES.NO_ENTENDIDO) break;
      texto = resultado.motivo === 'pregunta' ? TEXTOS_VOZ.derivarPregunta(fila.titulo) : TEXTOS_VOZ.reintento(fila.titulo);
    }

    if (cancelada) {
      set({ fase: 'cancelada' });
      return estado;
    }
    if (estado.fase === 'no_disponible') return estado;

    let exito = false;
    if (resultado.intencion === INTENCIONES.CONFIRMAR) {
      await confirmar(fila.id, 'voz');
      exito = true;
      await decir(TEXTOS_VOZ.confirmado);
      set({ fase: 'confirmado' });
    } else if (resultado.intencion === INTENCIONES.NEGAR) {
      await decir(TEXTOS_VOZ.negado);
      set({ fase: 'negado' });
    } else {
      await decir(TEXTOS_VOZ.alternativa);
      set({ fase: 'alternativa' });
    }

    // Métrica de uso: solo metadatos (nunca audio ni lo que se dijo)
    try {
      await registrarMetrica({
        intencion: resultado.intencion,
        exito,
        intentos: intento,
        duracion_ms: ahora().getTime() - inicio.getTime(),
        reconocido_en: ahora().toISOString(),
      });
    } catch {
      // una métrica que no se guarda no debe afectar la confirmación
    }
    return estado;
  }

  function cancelar() {
    cancelada = true;
    tts.detener();
    stt.cancelar();
  }

  return {
    iniciar,
    cancelar,
    getEstado: () => estado,
    suscribir(fn) {
      oyentes.add(fn);
      return () => oyentes.delete(fn);
    },
  };
}
