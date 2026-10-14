// Validaciones locales mínimas para dar respuesta inmediata en pantalla.
// El backend vuelve a validar todo.

export function validarRegistro({ nombre_completo, email, password }) {
  const errores = {};
  if (!nombre_completo.trim()) errores.nombre_completo = 'Escribí tu nombre.';
  if (!/^\S+@\S+\.\S+$/.test(email.trim())) errores.email = 'Revisá el email.';
  if (password.length < 8) errores.password = 'Usá al menos 8 caracteres.';
  return errores;
}

const HORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// Normaliza "8:5", "08:05", "8.30" → "08:05", "08:30"; null si no es válida
export function normalizarHora(texto) {
  const m = /^(\d{1,2})[:.](\d{1,2})$/.exec(texto.trim());
  if (!m) return null;
  const hora = `${m[1].padStart(2, '0')}:${m[2].padStart(2, '0')}`;
  return HORA_RE.test(hora) ? hora : null;
}

export function validarMedicamento({ nombre, horarios }) {
  const errores = {};
  if (!nombre.trim()) errores.nombre = 'Escribí el nombre del medicamento.';
  const horas = horarios.map(normalizarHora);
  if (!horas.length || horas.some((h) => h === null)) errores.horarios = 'Revisá los horarios (formato 08:00).';
  return errores;
}

// fecha "AAAA-MM-DD" + hora "HH:MM" (hora local del teléfono) → ISO UTC
export function fechaHoraLocalAISO(fecha, hora) {
  const mf = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha.trim());
  const h = normalizarHora(hora);
  if (!mf || !h) return null;
  const [hh, mm] = h.split(':').map(Number);
  const d = new Date(Number(mf[1]), Number(mf[2]) - 1, Number(mf[3]), hh, mm);
  if (Number.isNaN(d.getTime()) || d.getMonth() !== Number(mf[2]) - 1) return null;
  return d.toISOString();
}

export function validarCita({ titulo, fecha, hora }) {
  const errores = {};
  if (!titulo.trim()) errores.titulo = 'Escribí de qué es la cita.';
  if (!fechaHoraLocalAISO(fecha, hora)) errores.fecha = 'Revisá la fecha (AAAA-MM-DD) y la hora (HH:MM).';
  return errores;
}
