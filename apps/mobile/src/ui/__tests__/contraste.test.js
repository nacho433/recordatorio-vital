// Validación del contraste por función (no a ojo): cada par de colores que la
// app usa para texto y controles, en cada paleta, contra los mínimos WCAG.
import { NIVELES, NIVELES_ORDEN } from '@rv/client';
import { PALETAS, PARES_DE_CONTROLES, PARES_DE_TEXTO, crearTema, relacionDeContraste } from '../tema';

const MINIMOS = {
  normal: { texto: 4.5, controles: 3 }, // WCAG AA (1.4.3) y controles (1.4.11)
  alto: { texto: 7, controles: 4.5 }, // WCAG AAA (1.4.6)
};

describe('contraste de las paletas', () => {
  it('la función coincide con valores conocidos de WCAG', () => {
    expect(relacionDeContraste('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(relacionDeContraste('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
    expect(relacionDeContraste('#767676', '#ffffff')).toBeCloseTo(4.54, 2); // el gris AA clásico
  });

  it.each(Object.keys(PALETAS))('paleta %s: todo el texto y los controles superan su mínimo', (nombre) => {
    const paleta = PALETAS[nombre];
    const fallas = [];
    for (const [a, b] of PARES_DE_TEXTO) {
      const r = relacionDeContraste(paleta[a], paleta[b]);
      if (r < MINIMOS[nombre].texto) fallas.push(`${a}/${b} ${r.toFixed(2)}`);
    }
    for (const [a, b] of PARES_DE_CONTROLES) {
      const r = relacionDeContraste(paleta[a], paleta[b]);
      if (r < MINIMOS[nombre].controles) fallas.push(`control ${a}/${b} ${r.toFixed(2)}`);
    }
    expect(fallas).toEqual([]);
  });

  it('las dos paletas tienen los mismos nombres de color (solo cambian los valores)', () => {
    expect(Object.keys(PALETAS.alto).sort()).toEqual(Object.keys(PALETAS.normal).sort());
  });
});

describe('tema por nivel', () => {
  it('aplica los valores de @rv/client a cada nivel', () => {
    for (const nivel of NIVELES_ORDEN) {
      const t = crearTema(nivel);
      expect(t.colors).toBe(PALETAS[NIVELES[nivel].nivel_contraste]);
      expect(t.TOUCH_MIN).toBe(NIVELES[nivel].toque_minimo);
      expect(t.espacio).toBe(NIVELES[nivel].espaciado);
    }
    expect(crearTema('estandar').font).toEqual({ normal: 20, grande: 24, titulo: 28, chico: 17 });
    expect(crearTema('asistido').font).toEqual({ normal: 25, grande: 30, titulo: 35, chico: 21 });
    expect(crearTema('maximo').font).toEqual({ normal: 30, grande: 36, titulo: 42, chico: 26 });
  });

  it('un nivel desconocido usa el estándar', () => {
    expect(crearTema('ultra').nivel).toBe('estandar');
  });
});
