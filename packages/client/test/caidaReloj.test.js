// Caída del reloj (6R.3b): el decodificador del teléfono contra el contrato
// compartido con el reloj (contratos/datalayer/caida-v1.json, que también
// verifica CodecCaida en apps/watch). Si uno cambia sin el otro, falla.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodificarCaidaReloj } from '../src/salud/caidaReloj.js';

const contrato = JSON.parse(readFileSync(fileURLToPath(new URL('../../../contratos/datalayer/caida-v1.json', import.meta.url)), 'utf8'));

describe('caída del reloj (contrato de la Data Layer)', () => {
  it('decodifica exactamente los datos del contrato en la caída del contrato', () => {
    expect(decodificarCaidaReloj(contrato.datos)).toEqual(contrato.caida);
  });

  it('la ruta del contrato termina en el id_origen', () => {
    expect(contrato.ruta).toBe(`/rv/caida/${contrato.datos.id_origen}`);
  });

  it('solo el evento: el contrato no trae datos del acelerómetro', () => {
    expect(Object.keys(contrato.datos).sort()).toEqual(['detectado_en', 'id_origen', 'v']);
  });

  it.each([
    ['otra versión', { v: 2 }],
    ['id_origen que no es UUID', { id_origen: 'x' }],
    ['instante inválido', { detectado_en: 'ayer' }],
    ['sin instante', { detectado_en: undefined }],
  ])('un ítem mal formado no se adivina: %s', (_c, cambio) => {
    expect(decodificarCaidaReloj({ ...contrato.datos, ...cambio })).toBeNull();
  });
});
