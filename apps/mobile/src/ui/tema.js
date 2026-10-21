// Tema dinámico por nivel de accesibilidad (Fase 8.1, docs/fase-8-accesibilidad.md).
//
// Regla 7.6: el nivel solo cambia la PRESENTACIÓN (tamaño de letra, contraste,
// tamaño mínimo de los toques y espacio). Los componentes arman sus estilos con
// el tema (useEstilos), pero su estructura es la misma en los 3 niveles: lo
// verifica src/__tests__/estructura.test.js.
//
// Los valores de cada nivel están en @rv/client (accesibilidad/niveles.js),
// compartidos con el panel.
import { createContext, useContext, useMemo } from 'react';
import { NIVELES } from '@rv/client';

// Paletas validadas por función (src/ui/__tests__/contraste.test.js):
// - normal: todo texto ≥ 4,5:1 (WCAG AA) y bordes de controles ≥ 3:1;
// - alto:   todo texto ≥ 7:1 (WCAG AAA) y bordes ≥ 4,5:1.
export const PALETAS = Object.freeze({
  normal: Object.freeze({
    fondo: '#ffffff',
    texto: '#1a1a1a',
    textoSuave: '#4a4a4a',
    primario: '#0d47a1',
    primarioTexto: '#ffffff',
    exito: '#1b5e20',
    exitoFondo: '#e8f5e9',
    alerta: '#b71c1c',
    alertaFondo: '#ffebee',
    aviso: '#7a4f00',
    avisoFondo: '#fff8e1',
    // Antes #9e9e9e (2,68:1, por debajo del 3:1 de WCAG para controles): corregido en la 8.1
    borde: '#767676',
    tarjeta: '#f5f7fa',
    // Borde decorativo de las tarjetas (no es un control: la tarjeta ya tiene fondo propio)
    bordeTarjeta: '#d0d7e2',
    // Fondo suave del color primario (estado "escuchando" de la voz); el texto encima es 'texto'
    primarioFondo: '#e3f2fd',
  }),
  alto: Object.freeze({
    fondo: '#ffffff',
    texto: '#000000',
    textoSuave: '#2b2b2b',
    primario: '#0a3880',
    primarioTexto: '#ffffff',
    exito: '#124116',
    exitoFondo: '#e8f5e9',
    alerta: '#8a0f0f',
    alertaFondo: '#ffebee',
    aviso: '#5a3a00',
    avisoFondo: '#fff8e1',
    borde: '#4a4a4a',
    tarjeta: '#f5f7fa',
    bordeTarjeta: '#4a4a4a',
    primarioFondo: '#e3f2fd',
  }),
});

// Tamaños base del nivel estándar (los de la Fase 3: ya pensados para adultos mayores)
const LETRA_BASE = { normal: 20, grande: 24, titulo: 28, chico: 17 };
const INTERLINEADO_BASE = 28;

export function crearTema(nivel = 'estandar') {
  const n = NIVELES[nivel] ?? NIVELES.estandar;
  const escala = n.escala_fuente;
  const font = Object.fromEntries(Object.entries(LETRA_BASE).map(([k, v]) => [k, Math.round(v * escala)]));
  return Object.freeze({
    nivel: n.nivel_soporte,
    colors: PALETAS[n.nivel_contraste],
    font: Object.freeze(font),
    interlineado: Math.round(INTERLINEADO_BASE * escala),
    TOUCH_MIN: n.toque_minimo,
    espacio: n.espaciado,
    bordeAncho: n.nivel_contraste === 'alto' ? 3 : 2,
  });
}

const TemaContext = createContext(crearTema('estandar'));

export function TemaProvider({ nivel = 'estandar', children }) {
  const tema = useMemo(() => crearTema(nivel), [nivel]);
  return <TemaContext.Provider value={tema}>{children}</TemaContext.Provider>;
}

export const useTema = () => useContext(TemaContext);

// Estilos de un componente para el tema actual. `crear` debe ser una función
// de módulo (estable): (tema) => StyleSheet.create({...}).
export function useEstilos(crear) {
  const tema = useTema();
  return useMemo(() => crear(tema), [tema, crear]);
}

// Relación de contraste WCAG 2.x entre dos colores #rrggbb
export function relacionDeContraste(a, b) {
  const luminancia = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [claro, oscuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (claro + 0.05) / (oscuro + 0.05);
}

// Pares texto/fondo que usa la app (lo que se lee) y bordes de controles
export const PARES_DE_TEXTO = [
  ['texto', 'fondo'], ['texto', 'tarjeta'], ['textoSuave', 'fondo'], ['textoSuave', 'tarjeta'],
  ['primario', 'fondo'], ['primarioTexto', 'primario'], ['primarioTexto', 'exito'], ['primarioTexto', 'alerta'],
  ['exito', 'exitoFondo'], ['exito', 'fondo'], ['aviso', 'avisoFondo'], ['alerta', 'alertaFondo'], ['alerta', 'fondo'],
  ['texto', 'exitoFondo'], ['texto', 'avisoFondo'], ['texto', 'alertaFondo'], ['texto', 'primarioFondo'],
  ['textoSuave', 'avisoFondo'], ['textoSuave', 'alertaFondo'], ['textoSuave', 'exitoFondo'], ['textoSuave', 'primarioFondo'],
];
export const PARES_DE_CONTROLES = [['borde', 'fondo'], ['primario', 'fondo'], ['alerta', 'fondo']];
