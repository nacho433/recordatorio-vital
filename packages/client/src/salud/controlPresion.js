// Control de presión (Fase 6R.6a): cuándo recordarle a la persona que se mida.
// Lo comparten la app (alarma, cumplido automático) y el panel (configuración y
// "¿se midió?"). La frecuencia la indica el médico: el formulario NO trae una
// por defecto y el sistema nunca la sugiere (regla 7.1).
import { normalizarHora } from '../validaciones.js';

export const TITULO_MEDICION = 'Tomarte la presión';

// Ventana del control (A1): lo cumple una lectura cuyo medido_en esté entre
// 60 min antes y 4 h después de la hora programada. Cuenta la hora de la
// MEDICIÓN, no la de sincronización. Los mismos valores que el job de omisión
// de reminders (VENTANA_MEDICION_DESPUES_MIN).
export const VENTANA_MEDICION = Object.freeze({ antesMin: 60, despuesMin: 240 });

export function lecturaCumpleControl(medidoEn, programadoPara) {
  const medida = Date.parse(medidoEn);
  const programada = Date.parse(programadoPara);
  if (!Number.isFinite(medida) || !Number.isFinite(programada)) return false;
  return medida >= programada - VENTANA_MEDICION.antesMin * 60000
    && medida <= programada + VENTANA_MEDICION.despuesMin * 60000;
}

// Qué control cumple una lectura (B1): entre los controles SIN cumplir cuya
// ventana contiene el medido_en, el más cercano a la hora programada. Si dos
// están a la misma distancia, el programado más temprano. Una medición cuenta
// para un solo control. controles: filas con { id, programado_para, estado }.
export function controlQueCumple(medidoEn, controles) {
  const medida = Date.parse(medidoEn);
  let elegido = null;
  for (const c of controles || []) {
    if (c.estado === 'confirmado' || !lecturaCumpleControl(medidoEn, c.programado_para)) continue;
    const distancia = Math.abs(medida - Date.parse(c.programado_para));
    const mejor = elegido && Math.abs(medida - Date.parse(elegido.programado_para));
    if (!elegido || distancia < mejor
      || (distancia === mejor && Date.parse(c.programado_para) < Date.parse(elegido.programado_para))) {
      elegido = c;
    }
  }
  return elegido;
}

// Cómo se cumplió (A3): automatico = con registro de presión; toque o voz =
// autorreporte "me medí con otro equipo", sin registro. En el piloto solo
// automatico cuenta como medición con dato.
export const conRegistro = (instancia) => instancia?.estado === 'confirmado' && instancia.canal_confirmacion === 'automatico';

export function estadoDeMedicion(instancia) {
  if (instancia?.estado === 'confirmado') {
    return conRegistro(instancia) ? 'Se midió (con registro)' : 'Dijo que se midió (sin registro)';
  }
  if (instancia?.estado === 'omitido') return 'No se midió';
  return 'Pendiente';
}

// --- Formulario --------------------------------------------------------------
export const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

// form: { hora, frecuencia_tipo, cada_n_dias (texto), dias_semana: [0..6], fecha_inicio: 'AAAA-MM-DD' }
// → { errores, datos }: datos es exactamente el cuerpo que espera reminders
export function controlDesdeFormulario(form) {
  const errores = {};
  const hora = normalizarHora(form.hora || '');
  if (!hora) errores.hora = 'Revisá la hora (formato 17:00).';
  if (!form.fecha_inicio || !FECHA_RE.test(form.fecha_inicio)) errores.fecha_inicio = 'Elegí desde qué día.';

  let frecuencia = null;
  if (form.frecuencia_tipo === 'cada_n_dias') {
    const n = /^\d{1,3}$/.test(String(form.cada_n_dias ?? '').trim()) ? Number(String(form.cada_n_dias).trim()) : NaN;
    if (!Number.isInteger(n) || n < 1 || n > 365) errores.cada_n_dias = 'Escribí cada cuántos días (1 = todos los días).';
    else frecuencia = { frecuencia_tipo: 'cada_n_dias', cada_n_dias: n };
  } else if (form.frecuencia_tipo === 'dias_semana') {
    const dias = [...new Set(form.dias_semana || [])].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
    if (!dias.length) errores.dias_semana = 'Elegí al menos un día.';
    else frecuencia = { frecuencia_tipo: 'dias_semana', dias_semana: dias };
  } else {
    // Sin opción por defecto: la frecuencia la indica el médico
    errores.frecuencia_tipo = 'Elegí la frecuencia que indicó el médico.';
  }

  if (Object.keys(errores).length) return { errores, datos: null };
  return { errores, datos: { hora, ...frecuencia, fecha_inicio: form.fecha_inicio } };
}

// Control del backend → valores del formulario. Uno nuevo arranca SIN frecuencia.
export function formularioDeControl(c) {
  return {
    hora: c?.hora ?? '',
    frecuencia_tipo: c?.frecuencia_tipo ?? '',
    cada_n_dias: c?.cada_n_dias != null ? String(c.cada_n_dias) : '',
    dias_semana: c?.dias_semana ?? [],
    fecha_inicio: c?.fecha_inicio ?? '',
  };
}

// "Todos los días a las 17:00", "Cada 2 días a las 17:00", "Lunes y jueves a las 17:00"
export function describirControl(c) {
  const a = `a las ${c.hora}`;
  if (c.frecuencia_tipo === 'cada_n_dias') {
    return c.cada_n_dias === 1 ? `Todos los días ${a}` : `Cada ${c.cada_n_dias} días ${a}`;
  }
  const dias = (c.dias_semana || []).map((d) => DIAS_SEMANA[d]);
  if (dias.length === 7) return `Todos los días ${a}`;
  const lista = dias.length > 1 ? `${dias.slice(0, -1).join(', ')} y ${dias.at(-1).toLowerCase()}` : dias[0];
  return `${lista} ${a}`;
}
