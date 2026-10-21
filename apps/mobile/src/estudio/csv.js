// Exportación de las sesiones de estudio (Fase 8.2b). Une las dos tablas: de la
// sesión, codigo_participante y fase; de cada evento, el resto. Anónima: nunca
// incluye nombre ni user_id (no existen en estas tablas).

export const COLUMNAS = [
  'codigo_participante', 'fase', 'tipo_evento', 'tarea', 'inicio', 'fin', 'duracion_ms', 'exito', 'nivel_accesibilidad',
];

// RFC 4180: comillas si hay coma, comillas o salto de línea
function celda(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function construirCSV(lotes) {
  const filas = [COLUMNAS.join(',')];
  for (const { sesion, eventos } of lotes) {
    for (const e of eventos) {
      const fila = { codigo_participante: sesion.codigo_participante, fase: sesion.fase, ...e };
      filas.push(COLUMNAS.map((c) => celda(fila[c])).join(','));
    }
  }
  return `${filas.join('\r\n')}\r\n`;
}

const mediana = (xs) => {
  if (!xs.length) return null;
  const v = [...xs].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2);
};

// Resumen de una sesión para chequear en el momento
export function resumen(eventos) {
  const tareas = {};
  for (const e of eventos.filter((x) => x.tipo_evento === 'tarea')) {
    const t = (tareas[e.tarea] ??= { cantidad: 0, exitosas: 0, duraciones: [] });
    t.cantidad += 1;
    t.exitosas += e.exito ? 1 : 0;
    t.duraciones.push(e.duracion_ms);
  }
  return {
    toques_fallidos: eventos.filter((e) => e.tipo_evento === 'toque_fallido').length,
    toques_accidentales: eventos.filter((e) => e.tipo_evento === 'toque_accidental').length,
    tareas: Object.fromEntries(Object.entries(tareas).map(([k, t]) => [k, { cantidad: t.cantidad, exitosas: t.exitosas, mediana_ms: mediana(t.duraciones) }])),
  };
}
