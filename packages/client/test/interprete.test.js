import { describe, expect, it } from 'vitest';
import { interpretarRespuesta, normalizar, INTENCIONES } from '../src/voz/interprete.js';
import { TEXTOS_VOZ } from '../src/voz/textos.js';

const intencion = (x) => interpretarRespuesta(x).intencion;
const { CONFIRMAR, NEGAR, NO_ENTENDIDO } = INTENCIONES;

describe('normalizar', () => {
  it('quita mayúsculas, tildes, signos y muletillas', () => {
    expect(normalizar('¡Eh, SÍ, ya la tomé!')).toBe('si ya la tome');
    expect(normalizar('  che,  bueno... listo  ')).toBe('listo');
    expect(normalizar(null)).toBe('');
  });
});

describe('confirmar', () => {
  it.each([
    'sí', 'Sí.', 'si si', 'ya la tomé', 'la tomé', 'Ya lo tomé', 'me la tomé hace un rato',
    'tomé la pastilla', 'Tomé', 'listo', 'ya está', 'hecho', 'ya', 'Sí, ya la tomé',
    'eh sí', 'claro', 'obvio', 'por supuesto', 'ya me la tomé recién',
  ])('"%s" → confirmar', (frase) => {
    expect(intencion(frase)).toBe(CONFIRMAR);
  });
});

describe('negar', () => {
  it.each([
    'no', 'No.', 'todavía no', 'aún no', 'después', 'más tarde', 'en un rato', 'ahora no',
    'no la tomé', 'no, no la tomé', 'todavía no la tomé', 'no lo tomé todavía', 'me olvidé',
    'me la olvidé', 'ahora la tomo', 'la voy a tomar', 'ya no',
  ])('"%s" → negar', (frase) => {
    expect(intencion(frase)).toBe(NEGAR);
  });

  it('la negación del verbo tiene prioridad sobre "tomé"', () => {
    expect(interpretarRespuesta('no la tomé')).toEqual({ intencion: NEGAR, frase: 'no la tome' });
  });
});

describe('ante la duda no se confirma', () => {
  it.each([
    ['creo que sí', 'duda'],
    ['capaz que sí', 'duda'],
    ['no sé', 'duda'],
    ['no me acuerdo', 'duda'],
    ['no me olvidé', 'duda'],
    ['sí, todavía no', 'conflicto'],
    ['no, ya la tomé', 'conflicto'],
    ['banana', 'sin_coincidencia'],
    ['', 'vacio'],
  ])('"%s" → no_entendido (%s)', (frase, motivo) => {
    expect(interpretarRespuesta(frase)).toMatchObject({ intencion: NO_ENTENDIDO, motivo });
  });
});

describe('preguntas (regla 7.1: no se responden)', () => {
  it.each([
    '¿cuánto tengo que tomar?', 'cuánto tengo que tomar', '¿me hace mal?', 'me hace mal tomarla con café',
    'puedo tomarla con comida', 'qué pasa si no la tomo', '¿ya la tomé?',
  ])('"%s" → no_entendido (pregunta)', (frase) => {
    expect(interpretarRespuesta(frase)).toMatchObject({ intencion: NO_ENTENDIDO, motivo: 'pregunta' });
  });
});

describe('alternativas del reconocedor', () => {
  it('si coinciden, se acepta la intención', () => {
    expect(intencion(['sí ya la tomé', 'si ya lo tome', 'si ya la tome'])).toBe(CONFIRMAR);
  });

  it('si la principal no se entiende pero otra sí, se usa esa', () => {
    expect(intencion(['ya la tormé', 'ya la tomé'])).toBe(CONFIRMAR);
  });

  it('si se contradicen, no se adivina', () => {
    expect(interpretarRespuesta(['sí', 'no'])).toMatchObject({ intencion: NO_ENTENDIDO, motivo: 'conflicto' });
  });

  it('lista vacía o nula', () => {
    expect(intencion([])).toBe(NO_ENTENDIDO);
    expect(intencion(null)).toBe(NO_ENTENDIDO);
  });
});

describe('textos hablados', () => {
  it('nombran el remedio y no dan indicaciones médicas', () => {
    expect(TEXTOS_VOZ.pregunta('Enalapril 10 mg')).toBe('Es hora de tu Enalapril 10 mg. ¿Ya la tomaste?');
    expect(TEXTOS_VOZ.derivarPregunta('Enalapril 10 mg')).toMatch(/consultarlo con tu médico/);
    const todos = [TEXTOS_VOZ.confirmado, TEXTOS_VOZ.negado, TEXTOS_VOZ.alternativa, TEXTOS_VOZ.reintento('X')].join(' ');
    expect(todos).not.toMatch(/dosis|mg|deberías|tenés que tomar/i);
  });
});
