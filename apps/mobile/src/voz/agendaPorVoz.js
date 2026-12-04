// Agendar un remedio o una cita con la voz (Fase 5b, V.3, docs/fase-5b-agenda-por-voz.md).
// Máquina de estados sin React, con los mismos adaptadores de voz que la
// confirmación (conversacion.js):
//
//   tipo ("¿turno o medicación?") → datos (pide lo que falte) → confirmar (lee
//   lo entendido y espera "sí") → guardando → guardado | error
//
// - Nunca guarda sin un "sí" (o el botón "Sí, guardar"). Lo que no entiende lo
//   vuelve a preguntar hasta MAX_INTENTOS veces; después ofrece el formulario.
// - Los botones de la pantalla responden en cualquier paso (responder): cortan
//   la voz y el micrófono. La voz es una ayuda, no la única forma.
// - Regla 7.1: solo registra lo que dice la persona.
// - Guardar requiere red (como el formulario): sin red, lo dice y no guarda.
// - No se registra nada de lo dicho (ni audio ni texto).
import {
  TEXTOS_AGENDA, TIPOS_AGENDA, interpretarTipo, interpretarMedicacion, interpretarNombre, combinarMedicacion,
  completarMedicacion, aplicarFranjaMedicacion, interpretarCita, combinarCita, completarCita, interpretarFranja,
  interpretarConfirmacion, resolverAmbigua, describirMedicacion, describirCita, preguntaFranja,
} from '@rv/client';
import { MENSAJES_NO_DISPONIBLE } from './disponibilidad';

export const MAX_INTENTOS = 2;

const ERRORES_MEDICACION = {
  frecuencia_dias: TEXTOS_AGENDA.frecuenciaDias,
  frecuencia_invalida: TEXTOS_AGENDA.frecuenciaInvalida,
  demasiados_horarios: TEXTOS_AGENDA.demasiadosHorarios,
  duracion_mes: TEXTOS_AGENDA.duracionMes,
  duracion_invalida: TEXTOS_AGENDA.duracionInvalida,
};

const BORRADOR_MEDICACION = { nombre: '', dosis: '', horas: [], frecuenciaH: null, duracion: null, error: null };
const BORRADOR_CITA = { titulo: '', categoria: 'consulta', fecha: null, hora: null };

// "8" a secas, como respuesta a "¿A qué hora…?", es "a las 8"
const conHora = (texto) => (/^\s*\d{1,2}([:.]\d{2})?\s*$/.test(texto) ? `a las ${texto}` : texto);

export function createAgendaPorVoz({ tts, stt, guardarMedicacion, guardarCita, ahora = () => new Date(), timeoutMs = 10000 }) {
  let estado = { fase: 'inicial' };
  let cancelada = false;
  let toque = null;
  const oyentes = new Set();
  const set = (cambios) => {
    estado = { ...estado, ...cambios };
    oyentes.forEach((fn) => fn(estado));
  };

  async function decir(texto) {
    set({ fase: 'hablando', mensaje: texto });
    await tts.hablar(texto);
  }

  // Habla y escucha. Devuelve { texto, alternativas } o { toque } o { error }.
  async function preguntar(texto, idioma) {
    await decir(texto);
    if (cancelada) return { cancelada: true };
    if (toque) return { toque: tomarToque() };
    set({ fase: 'escuchando' });
    const oido = await stt.escuchar({ idioma, timeoutMs });
    if (cancelada) return { cancelada: true };
    if (toque) return { toque: tomarToque() };
    if (oido.error) return { error: oido.error };
    const alternativas = oido.alternativas ?? [];
    set({ fase: 'interpretando', oido: alternativas[0] ?? null });
    return { texto: alternativas[0] ?? '', alternativas };
  }

  function tomarToque() {
    const v = toque;
    toque = null;
    return v;
  }

  function terminar(cambios) {
    set(cambios);
    return estado;
  }

  async function sinVoz(error) {
    const motivo = error === 'permiso' ? 'permiso' : 'error';
    return terminar({ fase: 'no_disponible', motivo, mensaje: MENSAJES_NO_DISPONIBLE[motivo] ?? TEXTOS_AGENDA.alternativa });
  }

  async function alternativa() {
    await decir(TEXTOS_AGENDA.alternativa);
    return terminar({ fase: 'alternativa', mensaje: TEXTOS_AGENDA.alternativa });
  }

  async function cancelarPorPedido() {
    await decir(TEXTOS_AGENDA.cancelado);
    return terminar({ fase: 'cancelada' });
  }

  // ---- paso 1: ¿turno o medicación?
  async function pasoTipo(idioma) {
    let texto = TEXTOS_AGENDA.preguntaTipo;
    for (let intento = 1; intento <= MAX_INTENTOS; intento += 1) {
      const r = await preguntar(texto, idioma);
      if (r.cancelada || r.error) return r;
      const tipo = r.toque ?? interpretarTipo(r.texto);
      if (tipo === TIPOS_AGENDA.MEDICACION || tipo === TIPOS_AGENDA.CITA || tipo === TIPOS_AGENDA.CANCELAR) {
        return { tipo, texto: r.texto ?? '' };
      }
      texto = TEXTOS_AGENDA.reintentoTipo;
    }
    return { tipo: null };
  }

  // ---- paso 2: los datos, pidiendo lo que falte
  function siguienteMedicacion(b) {
    const c = completarMedicacion(b, ahora());
    if (c.falta === 'error') return { ...c, pregunta: ERRORES_MEDICACION[c.error] };
    const pregunta = {
      nombre: b.horas.length || b.frecuenciaH ? TEXTOS_AGENDA.pedirNombre : TEXTOS_AGENDA.pedirMedicacion,
      hora: TEXTOS_AGENDA.pedirHora,
      primera_hora: TEXTOS_AGENDA.pedirPrimeraHora,
      franja: c.hora ? preguntaFranja(c.hora) : null,
    }[c.falta];
    return { ...c, pregunta };
  }

  function responderMedicacion(b, c, texto) {
    if (c.falta === 'franja') {
      const franja = interpretarFranja(texto);
      return franja ? aplicarFranjaMedicacion(b, c.indice, franja) : b;
    }
    if (c.falta === 'error' && c.error.startsWith('duracion')) {
      // se descarta la duración que no se admite ("por un mes") y se escucha de nuevo
      return combinarMedicacion({ ...b, duracion: null }, interpretarMedicacion(texto, ahora()));
    }
    if (c.falta === 'error') {
      // se descarta la frecuencia que no se admite y se escucha de nuevo
      return combinarMedicacion({ ...b, frecuenciaH: null, horas: c.error === 'demasiados_horarios' ? [] : b.horas }, interpretarMedicacion(texto, ahora()));
    }
    const leido = interpretarMedicacion(['hora', 'primera_hora'].includes(c.falta) ? conHora(texto) : texto, ahora());
    if (c.falta === 'nombre' && !leido.nombre && (b.horas.length || b.frecuenciaH)) {
      return { ...b, nombre: interpretarNombre(texto) };
    }
    return combinarMedicacion(b, leido);
  }

  function siguienteCita(b) {
    const c = completarCita(b, ahora());
    const pregunta = {
      titulo: b.fecha || b.hora ? TEXTOS_AGENDA.pedirTitulo : TEXTOS_AGENDA.pedirCita,
      fecha: TEXTOS_AGENDA.pedirFecha,
      hora: TEXTOS_AGENDA.pedirHoraCita,
      fecha_pasada: TEXTOS_AGENDA.fechaPasada,
      franja: c.hora ? preguntaFranja(c.hora) : null,
    }[c.falta];
    return { ...c, pregunta };
  }

  function responderCita(b, c, texto) {
    if (c.falta === 'franja') {
      const franja = interpretarFranja(texto);
      return franja ? { ...b, hora: resolverAmbigua(b.hora, franja) } : b;
    }
    const base = c.falta === 'fecha_pasada' ? { ...b, fecha: null } : b;
    const leido = interpretarCita(c.falta === 'hora' ? conHora(texto) : texto, ahora());
    return combinarCita(base, leido);
  }

  async function pasoDatos(tipo, primeraFrase, idioma) {
    const esMedicacion = tipo === TIPOS_AGENDA.MEDICACION;
    const siguiente = esMedicacion ? siguienteMedicacion : siguienteCita;
    const responder = esMedicacion ? responderMedicacion : responderCita;
    // Si ya lo dijo todo junto ("turno con el dentista el martes a las 10"), se usa
    let b = esMedicacion
      ? combinarMedicacion(BORRADOR_MEDICACION, interpretarMedicacion(primeraFrase, ahora()))
      : combinarCita(BORRADOR_CITA, interpretarCita(primeraFrase, ahora()));
    let fallos = 0;
    let previa = null;
    for (;;) {
      const c = siguiente(b);
      if (c.falta === null) return { datos: c.datos };
      // una frecuencia en días no tiene arreglo con la voz: se ofrece el formulario
      if (c.falta === 'error' && c.error === 'frecuencia_dias') {
        await decir(c.pregunta);
        return { formulario: true };
      }
      const pregunta = fallos > 0 && previa === c.pregunta ? `${TEXTOS_AGENDA.noEntendi} ${c.pregunta}` : c.pregunta;
      previa = c.pregunta;
      const r = await preguntar(pregunta, idioma);
      if (r.cancelada || r.error) return r;
      if (r.toque === TIPOS_AGENDA.CANCELAR || (r.texto && interpretarTipo(r.texto) === TIPOS_AGENDA.CANCELAR && !/\d/.test(r.texto))) {
        return { tipo: TIPOS_AGENDA.CANCELAR };
      }
      const nuevo = r.texto ? responder(b, c, r.texto) : b;
      if (JSON.stringify(nuevo) === JSON.stringify(b)) {
        fallos += 1;
        if (fallos >= MAX_INTENTOS) return { formulario: true };
      } else {
        fallos = 0;
      }
      b = nuevo;
    }
  }

  // ---- paso 3: lectura y confirmación
  async function pasoConfirmar(tipo, datos, idioma) {
    const resumen = tipo === TIPOS_AGENDA.MEDICACION ? describirMedicacion(datos, ahora()) : describirCita(datos, ahora());
    set({ resumen, datos, paso: 'confirmar' });
    let texto = resumen;
    for (let intento = 1; intento <= MAX_INTENTOS; intento += 1) {
      const r = await preguntar(texto, idioma);
      if (r.cancelada || r.error) return r;
      const decision = r.toque ?? interpretarConfirmacion(r.alternativas);
      if (decision === 'confirmar' || decision === 'negar' || decision === TIPOS_AGENDA.CANCELAR) return { decision };
      texto = TEXTOS_AGENDA.reintentoConfirmacion;
    }
    return { decision: null };
  }

  async function guardar(tipo, datos) {
    set({ fase: 'guardando', mensaje: null });
    try {
      if (tipo === TIPOS_AGENDA.MEDICACION) await guardarMedicacion(datos);
      else await guardarCita(datos);
    } catch (err) {
      const mensaje = err?.isNetwork ? TEXTOS_AGENDA.sinConexion : TEXTOS_AGENDA.falla;
      if (!cancelada) await decir(mensaje);
      return terminar({ fase: 'error', mensaje, sinConexion: Boolean(err?.isNetwork) });
    }
    const mensaje = tipo === TIPOS_AGENDA.MEDICACION ? TEXTOS_AGENDA.guardadoMedicacion : TEXTOS_AGENDA.guardadoCita;
    // ya está guardado: aunque salga de la pantalla, el resultado es "guardado"
    set({ fase: 'guardado', mensaje });
    if (!cancelada) await tts.hablar(mensaje);
    return estado;
  }

  // Una falla inesperada nunca deja la pantalla trabada en "Un momento…":
  // se corta la voz y se ofrece el formulario. En el log queda solo el tipo y
  // el mensaje del error (nunca lo que dijo la persona).
  async function iniciar() {
    try {
      return await recorrer();
    } catch (err) {
      console.error('[agenda] falla', err?.name, err?.message, err?.stack);
      tts.detener();
      stt.cancelar();
      return terminar({ fase: 'alternativa', mensaje: TEXTOS_AGENDA.alternativa });
    }
  }

  async function recorrer() {
    cancelada = false;
    toque = null;
    set({ fase: 'preparando', mensaje: null, oido: null, resumen: null, datos: null, tipo: null, paso: 'tipo' });

    const disp = await stt.disponibilidad();
    if (cancelada) return estado;
    if (!disp.disponible) {
      return terminar({ fase: 'no_disponible', motivo: disp.motivo, idioma: disp.idioma, mensaje: MENSAJES_NO_DISPONIBLE[disp.motivo] });
    }
    if (!(await stt.pedirPermiso())) return terminar({ fase: 'no_disponible', motivo: 'permiso', mensaje: MENSAJES_NO_DISPONIBLE.permiso });
    const { idioma } = disp;

    const t = await pasoTipo(idioma);
    if (t.cancelada || cancelada) return terminar({ fase: 'cancelada' });
    if (t.error) return sinVoz(t.error);
    if (t.tipo === TIPOS_AGENDA.CANCELAR) return cancelarPorPedido();
    if (!t.tipo) return alternativa();
    set({ tipo: t.tipo, paso: 'datos' });

    let primera = t.texto;
    for (let vuelta = 1; vuelta <= MAX_INTENTOS; vuelta += 1) {
      const d = await pasoDatos(t.tipo, primera, idioma);
      if (d.cancelada || cancelada) return terminar({ fase: 'cancelada' });
      if (d.error) return sinVoz(d.error);
      if (d.tipo === TIPOS_AGENDA.CANCELAR) return cancelarPorPedido();
      if (d.formulario) {
        if (estado.fase !== 'hablando') await decir(TEXTOS_AGENDA.alternativa);
        return terminar({ fase: 'alternativa', mensaje: TEXTOS_AGENDA.alternativa });
      }

      const c = await pasoConfirmar(t.tipo, d.datos, idioma);
      if (c.cancelada || cancelada) return terminar({ fase: 'cancelada' });
      if (c.error) return sinVoz(c.error);
      if (c.decision === 'confirmar') return guardar(t.tipo, d.datos);
      if (c.decision === TIPOS_AGENDA.CANCELAR) return cancelarPorPedido();
      if (!c.decision) return alternativa();
      // "no": se empieza de nuevo con los datos (una vez más)
      if (vuelta < MAX_INTENTOS) await decir(TEXTOS_AGENDA.negado);
      set({ resumen: null, datos: null, paso: 'datos' });
      primera = '';
    }
    return alternativa();
  }

  // Respuesta con un botón: 'medicacion' | 'cita' | 'confirmar' | 'negar' | 'cancelar'
  function responder(valor) {
    toque = valor;
    tts.detener();
    stt.cancelar();
  }

  // Al salir de la pantalla: se cortan la voz y el micrófono, sin decir nada
  function cancelar() {
    cancelada = true;
    tts.detener();
    stt.cancelar();
  }

  return {
    iniciar,
    responder,
    cancelar,
    getEstado: () => estado,
    suscribir(fn) {
      oyentes.add(fn);
      return () => oyentes.delete(fn);
    },
  };
}
