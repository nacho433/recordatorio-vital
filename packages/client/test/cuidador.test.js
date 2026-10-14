import { describe, it, expect, vi, beforeEach } from 'vitest';
import { separarVinculos, describirAviso } from '../src/cuidador/cuidador.js';

describe('vista del cuidador', () => {
  it('separa activos y pendientes propios, sin revocados ni ajenos', () => {
    const rels = [
      { id: 'r1', cuidador_id: 'c1', estado: 'activo' },
      { id: 'r2', cuidador_id: 'c1', estado: 'pendiente' },
      { id: 'r3', cuidador_id: 'c1', estado: 'revocado' },
      { id: 'r4', cuidador_id: 'otro', estado: 'activo' },
    ];
    const { activos, pendientes } = separarVinculos(rels, 'c1');
    expect(activos.map((r) => r.id)).toEqual(['r1']);
    expect(pendientes.map((r) => r.id)).toEqual(['r2']);
  });

  it('describe una toma sin confirmar y una posible caída (urgente)', () => {
    const toma = describirAviso({
      id: 'n1', reminder_instance_id: 'i1', estado_entrega: 'entregado', nivel_escalamiento: 1, enviado_en: '2026-10-10T12:00:00Z',
    });
    expect(toma).toMatchObject({ titulo: 'Toma sin confirmar', urgente: false, estado: 'Recibido en el teléfono', nivel: 1 });

    const caida = describirAviso({
      id: 'n2', reminder_instance_id: null, estado_entrega: 'fallido', nivel_escalamiento: 1, enviado_en: '2026-10-10T12:00:00Z',
    });
    expect(caida).toMatchObject({ titulo: 'Posible caída', urgente: true, estado: 'No se pudo enviar' });
  });
});
