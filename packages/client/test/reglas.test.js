// Motor de accesibilidad (8.2a): cada regla se dispara con su historial y solo esa.
import { describe, expect, it } from 'vitest';
import {
  evaluar, fechaLocal, MOTIVOS, registrarDemora, registrarToqueAccidental, registrarVoz, silenciarDesde,
} from '../src/accesibilidad/reglas.js';

const HOY = new Date(2026, 9, 20, 12, 0); // martes 20/10/2026, hora local
const haceDias = (n) => new Date(HOY.getFullYear(), HOY.getMonth(), HOY.getDate() - n, 12, 0);
const vacia = { dias: {} };

// Historial de `n` días con algo de uso normal (sin señales), para pasar la histéresis
function usoNormal(n = 5) {
  let t = vacia;
  for (let i = 0; i < n; i++) t = registrarDemora(t, haceDias(i), 3);
  return t;
}
const base = { nivel: 'estandar', ajusteManual: false, r1Evaluada: true, hoy: HOY };

describe('telemetría agregada por día', () => {
  it('registra demoras, toques y voz en el día local', () => {
    let t = registrarDemora(vacia, HOY, 12.4);
    t = registrarToqueAccidental(t, HOY);
    t = registrarVoz(t, HOY, { intentos: 3, noEntendidas: 2 });
    expect(t.dias[fechaLocal(HOY)]).toEqual({ demoras: [12], accidentales: 1, voz_intentos: 3, voz_no_entendidas: 2 });
  });

  it('solo conserva los últimos 7 días (retención mínima)', () => {
    let t = registrarDemora(vacia, haceDias(10), 5);
    t = registrarDemora(t, haceDias(6), 5);
    t = registrarDemora(t, HOY, 5);
    expect(Object.keys(t.dias).sort()).toEqual([fechaLocal(haceDias(6)), fechaLocal(HOY)]);
  });

  it('nunca guarda demoras negativas', () => {
    expect(registrarDemora(vacia, HOY, -5).dias[fechaLocal(HOY)].demoras).toEqual([0]);
  });
});

describe('reglas', () => {
  it('sin señales no sugiere nada', () => {
    expect(evaluar({ ...base, telemetria: usoNormal() })).toBeNull();
  });

  it('R1: letra grande del sistema, al primer uso (puede saltar a máximo)', () => {
    expect(evaluar({ ...base, r1Evaluada: false, escalaSistema: 1.35 })).toMatchObject({ regla: 'R1', nivelSugerido: 'asistido' });
    expect(evaluar({ ...base, r1Evaluada: false, escalaSistema: 1.7 })).toMatchObject({ regla: 'R1', nivelSugerido: 'maximo' });
    expect(evaluar({ ...base, r1Evaluada: false, escalaSistema: 1.1 })).toBeNull();
    expect(evaluar({ ...base, r1Evaluada: true, escalaSistema: 1.7 })).toBeNull(); // solo al primer uso
    expect(evaluar({ ...base, nivel: 'maximo', r1Evaluada: false, escalaSistema: 1.7 })).toBeNull(); // nunca baja ni repite
  });

  it('R2: mediana de demora > 20 min en al menos 4 días', () => {
    let t = vacia;
    for (let i = 0; i < 4; i++) t = registrarDemora(registrarDemora(t, haceDias(i), 30), haceDias(i), 25);
    expect(evaluar({ ...base, telemetria: t })).toEqual({
      regla: 'R2', nivelSugerido: 'asistido', motivo: MOTIVOS.R2, pregunta: '¿Querés letras y botones más grandes?',
    });
    // con 3 días lentos (y otros normales) no alcanza
    let t3 = usoNormal(5);
    for (let i = 0; i < 3; i++) t3 = registrarDemora(registrarDemora(t3, haceDias(i), 40), haceDias(i), 40);
    expect(evaluar({ ...base, telemetria: t3 })).toBeNull();
  });

  it('R3: 3 o más toques accidentales en la semana', () => {
    let t = usoNormal();
    for (let i = 0; i < 3; i++) t = registrarToqueAccidental(t, haceDias(i));
    expect(evaluar({ ...base, telemetria: t })).toMatchObject({ regla: 'R3', nivelSugerido: 'asistido' });
    expect(evaluar({ ...base, telemetria: registrarToqueAccidental(registrarToqueAccidental(usoNormal(), HOY), HOY) })).toBeNull();
  });

  it('R4: la voz no entiende la mitad o más, con al menos 6 intentos', () => {
    const t = registrarVoz(usoNormal(), HOY, { intentos: 6, noEntendidas: 3 });
    expect(evaluar({ ...base, telemetria: t })).toMatchObject({ regla: 'R4', nivelSugerido: 'asistido' });
    expect(evaluar({ ...base, telemetria: registrarVoz(usoNormal(), HOY, { intentos: 5, noEntendidas: 5 }) })).toBeNull(); // pocos intentos
    expect(evaluar({ ...base, telemetria: registrarVoz(usoNormal(), HOY, { intentos: 10, noEntendidas: 4 }) })).toBeNull(); // 40 %
  });

  it('cada regla dispara sola: un historial con una sola señal da esa regla', () => {
    const casos = {
      R3: (() => { let t = usoNormal(); for (let i = 0; i < 3; i++) t = registrarToqueAccidental(t, HOY); return t; })(),
      R4: registrarVoz(usoNormal(), HOY, { intentos: 8, noEntendidas: 6 }),
    };
    for (const [regla, telemetria] of Object.entries(casos)) {
      expect(evaluar({ ...base, telemetria }).regla).toBe(regla);
    }
  });

  it('histéresis: con menos de 4 días con datos no sugiere nada', () => {
    let t = vacia;
    for (let i = 0; i < 3; i++) t = registrarToqueAccidental(registrarToqueAccidental(t, haceDias(i)), haceDias(i));
    expect(evaluar({ ...base, telemetria: t })).toBeNull();
  });

  it('sube de a un nivel y nunca desde el máximo', () => {
    let t = usoNormal();
    for (let i = 0; i < 3; i++) t = registrarToqueAccidental(t, HOY);
    expect(evaluar({ ...base, nivel: 'asistido', telemetria: t }).nivelSugerido).toBe('maximo');
    expect(evaluar({ ...base, nivel: 'maximo', telemetria: t })).toBeNull();
  });

  it('con ajuste_manual no sugiere nada (la persona eligió)', () => {
    let t = usoNormal();
    for (let i = 0; i < 5; i++) t = registrarToqueAccidental(t, HOY);
    expect(evaluar({ ...base, ajusteManual: true, telemetria: t, r1Evaluada: false, escalaSistema: 2 })).toBeNull();
  });

  it('un "No" silencia el motor 7 días', () => {
    let t = usoNormal();
    for (let i = 0; i < 3; i++) t = registrarToqueAccidental(t, HOY);
    const hasta = silenciarDesde(HOY);
    expect(hasta).toBe('2026-10-27');
    expect(evaluar({ ...base, telemetria: t, silenciadoHasta: hasta })).toBeNull();
    const dentroDeUnaSemana = new Date(2026, 9, 27, 9, 0);
    let t2 = usoNormal(); // historial fresco al día 27
    for (let i = 0; i < 5; i++) t2 = registrarDemora(t2, new Date(2026, 9, 27 - i, 12), 3);
    for (let i = 0; i < 3; i++) t2 = registrarToqueAccidental(t2, dentroDeUnaSemana);
    expect(evaluar({ ...base, telemetria: t2, silenciadoHasta: hasta, hoy: dentroDeUnaSemana })).toMatchObject({ regla: 'R3' });
  });

  it('los motivos no juzgan ni hablan de salud', () => {
    for (const m of Object.values(MOTIVOS)) expect(m).not.toMatch(/problema|dificultad|deterioro|enfermedad|edad|torpe/i);
  });
});
