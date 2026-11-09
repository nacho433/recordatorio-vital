// Pulso del reloj (6R.2b): el decodificador del teléfono contra el contrato
// compartido con el reloj (contratos/datalayer/pulso-v1.json, que también
// verifica CodecPulso en apps/watch). Si uno cambia sin el otro, falla.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodificarPulsoReloj } from '../src/salud/pulsoReloj.js';

const contrato = JSON.parse(readFileSync(fileURLToPath(new URL('../../../contratos/datalayer/pulso-v1.json', import.meta.url)), 'utf8'));

describe('pulso del reloj (contrato de la Data Layer)', () => {
  it('decodifica exactamente los datos del contrato en la lectura del contrato', () => {
    expect(decodificarPulsoReloj(contrato.datos)).toEqual(contrato.lectura);
  });

  it('la ruta del contrato termina en el id_origen de los datos', () => {
    expect(contrato.ruta).toBe(`/rv/pulso/${contrato.datos.id_origen}`);
  });

  it.each([
    ['otra versión', { v: 2 }],
    ['sin versión', { v: undefined }],
    ['id_origen que no es UUID', { id_origen: 'hc-1' }],
    ['pulso como texto', { frecuencia_cardiaca: '72' }],
    ['pulso con decimales', { frecuencia_cardiaca: 72.5 }],
    ['pulso fuera del rango técnico', { frecuencia_cardiaca: 251 }],
    ['instante inválido', { medido_en: 'ayer' }],
  ])('un ítem mal formado no se adivina: %s', (_caso, cambio) => {
    expect(decodificarPulsoReloj({ ...contrato.datos, ...cambio })).toBeNull();
  });

  it('nunca inventa presión: la lectura del reloj es solo pulso', () => {
    const l = decodificarPulsoReloj(contrato.datos);
    expect(l).not.toHaveProperty('sistolica');
    expect(l).not.toHaveProperty('diastolica');
  });

  it('nada o algo que no es un objeto: null', () => {
    expect(decodificarPulsoReloj(null)).toBeNull();
    expect(decodificarPulsoReloj('x')).toBeNull();
  });
});
