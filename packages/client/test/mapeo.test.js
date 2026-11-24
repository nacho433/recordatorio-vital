import { describe, it, expect, vi, beforeEach } from 'vitest';
import { aFilaLocal, tituloDe, textoAvisoCita, rangoDelDia, puedeConfirmarse } from '../src/feed/mapeo.js';

const toma = {
  id: 'i1', tipo_origen: 'medicacion', origen_id: 'm1', programado_para: '2026-10-10T11:00:00.000Z',
  estado: 'pendiente', confirmado_en: null, canal_confirmacion: null,
  detalle: { nombre: 'Enalapril', dosis: '10 mg', instrucciones: null },
};
const cita = {
  id: 'i2', tipo_origen: 'cita', origen_id: 'a1', programado_para: '2026-10-10T16:00:00.000Z', estado: 'pendiente',
  detalle: { titulo: 'Cardiólogo', fecha_hora: '2026-10-11T16:00:00.000Z' },
};

describe('mapeo del feed a feed_cache', () => {
  it('arma el título de una toma con nombre y dosis', () => {
    expect(tituloDe(toma)).toBe('Enalapril 10 mg');
    expect(tituloDe({ ...toma, detalle: { nombre: 'Aspirina', dosis: null } })).toBe('Aspirina');
  });

  it('el título de una cita incluye cuándo es la cita', () => {
    expect(tituloDe(cita)).toMatch(/^Cardiólogo — /);
  });

  it('convierte al formato de la tabla local, con fechas en UTC', () => {
    const fila = aFilaLocal({ ...toma, programado_para: '2026-10-10T08:00:00-03:00' }, 'u1', '2026-10-10T10:00:00.000Z');
    expect(fila).toEqual({
      id: 'i1', user_id: 'u1', tipo_origen: 'medicacion', origen_id: 'm1', titulo: 'Enalapril 10 mg',
      programado_para: '2026-10-10T11:00:00.000Z', estado: 'pendiente', canal_confirmacion: null,
      confirmado_en: null, sincronizado_en: '2026-10-10T10:00:00.000Z', aviso: null,
    });
  });

  // Único aviso de cita de la persona: notificación local, sin red (línea base del A52)
  it('el aviso de una cita dice cuánto falta, la hora y el lugar', () => {
    const hora = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(cita.detalle.fecha_hora));
    expect(textoAvisoCita(cita)).toBe(`Cardiólogo en 24 h (${hora}).`);
    const media = { ...cita, programado_para: '2026-10-11T15:30:00.000Z', detalle: { ...cita.detalle, lugar: 'Hospital Italiano' } };
    expect(textoAvisoCita(media)).toBe(`Cardiólogo en 30 minutos (${hora}) — Hospital Italiano.`);
    expect(aFilaLocal(media, 'u1', 'x').aviso).toBe(textoAvisoCita(media));
    expect(textoAvisoCita(toma)).toBeNull();
  });

  it('solo las tomas no confirmadas se pueden confirmar (incluidas las omitidas)', () => {
    expect(puedeConfirmarse({ tipo_origen: 'medicacion', estado: 'pendiente' })).toBe(true);
    expect(puedeConfirmarse({ tipo_origen: 'medicacion', estado: 'omitido' })).toBe(true);
    expect(puedeConfirmarse({ tipo_origen: 'medicacion', estado: 'confirmado' })).toBe(false);
    expect(puedeConfirmarse({ tipo_origen: 'cita', estado: 'pendiente' })).toBe(false);
  });

  it('el día local va de 00:00 a 24:00', () => {
    const { desde, hasta } = rangoDelDia(new Date(2026, 9, 10, 15, 30));
    expect(new Date(desde)).toEqual(new Date(2026, 9, 10, 0, 0));
    expect(new Date(hasta)).toEqual(new Date(2026, 9, 11, 0, 0));
  });
});
