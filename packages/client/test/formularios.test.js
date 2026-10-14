import { describe, expect, it } from 'vitest';
import {
  medicamentoDesdeFormulario, formularioDeMedicamento, citaDesdeFormulario, formularioDeCita,
  reglaDesdeFormulario, isoAFechaYHoraLocal,
} from '../src/formularios.js';
import { createEndpoints } from '../src/api/endpoints.js';

describe('formulario de medicamento', () => {
  it('arma el cuerpo con horarios normalizados y sin campos vacíos', () => {
    const { errores, datos } = medicamentoDesdeFormulario({
      nombre: ' Enalapril ', dosis: '10 mg', instrucciones: '', fecha_inicio: '', fecha_fin: '',
      horarios: [{ hora: '8:00', dias_semana: [5, 1, 3, 1] }],
    });
    expect(errores).toEqual({});
    expect(datos).toEqual({ nombre: 'Enalapril', dosis: '10 mg', horarios: [{ hora: '08:00', dias_semana: [1, 3, 5] }] });
  });

  it('valida nombre, horarios, días y fechas', () => {
    expect(medicamentoDesdeFormulario({ nombre: '', horarios: [] }).errores).toMatchObject({ nombre: expect.any(String), horarios: expect.any(String) });
    expect(medicamentoDesdeFormulario({ nombre: 'X', horarios: [{ hora: '8', dias_semana: [1] }] }).errores.horarios).toMatch(/formato/);
    expect(medicamentoDesdeFormulario({ nombre: 'X', horarios: [{ hora: '08:00', dias_semana: [] }] }).errores.horarios).toMatch(/día/);
    expect(medicamentoDesdeFormulario({
      nombre: 'X', fecha_inicio: '2026-10-10', fecha_fin: '2026-10-01', horarios: [{ hora: '08:00', dias_semana: [1] }],
    }).errores.fecha_fin).toBeDefined();
  });

  it('carga un medicamento existente en el formulario', () => {
    const f = formularioDeMedicamento({ nombre: 'A', dosis: null, horarios: [{ id: 'h', hora: '20:00', dias_semana: [1] }] });
    expect(f).toMatchObject({ nombre: 'A', dosis: '', horarios: [{ hora: '20:00', dias_semana: [1] }] });
    expect(formularioDeMedicamento(null).horarios).toHaveLength(1);
  });
});

describe('formulario de cita', () => {
  it('arma la fecha-hora en UTC desde la hora local y vuelve a cargarla igual', () => {
    const { datos } = citaDesdeFormulario({ categoria: 'estudio', titulo: 'Análisis', fecha: '2026-11-20', hora: '09:30', lugar: '' });
    expect(datos).toEqual({ categoria: 'estudio', titulo: 'Análisis', fecha_hora: new Date(2026, 10, 20, 9, 30).toISOString() });
    expect(formularioDeCita({ ...datos, lugar: null })).toMatchObject({ fecha: '2026-11-20', hora: '09:30', lugar: '' });
    expect(isoAFechaYHoraLocal(datos.fecha_hora)).toEqual({ fecha: '2026-11-20', hora: '09:30' });
  });

  it('valida tipo, título y fecha', () => {
    expect(citaDesdeFormulario({ categoria: 'otra', titulo: '', fecha: '2026-02-31', hora: '10:00' }).errores)
      .toEqual({ categoria: expect.any(String), titulo: expect.any(String), fecha: expect.any(String) });
  });
});

describe('formulario de regla de escalamiento (tabla de la Fase 2.5)', () => {
  it('produce exactamente condicion, demora_minutos y accion', () => {
    const { datos } = reglaDesdeFormulario({ condicion: 'toma_omitida', demora_minutos: '30', accion: 'notificar_cuidadores' });
    expect(datos).toEqual({ condicion: 'toma_omitida', demora_minutos: 30, accion: 'notificar_cuidadores' });
    expect(Object.keys(datos).sort()).toEqual(['accion', 'condicion', 'demora_minutos']);
  });

  it('rechaza caídas, demoras inválidas y acciones desconocidas', () => {
    const { errores } = reglaDesdeFormulario({ condicion: 'caida_detectada', demora_minutos: '1.5', accion: 'otra' });
    expect(Object.keys(errores).sort()).toEqual(['accion', 'condicion', 'demora_minutos']);
    expect(reglaDesdeFormulario({ condicion: 'cita_proxima', demora_minutos: '', accion: 'notificar_usuario' }).errores.demora_minutos).toBeDefined();
    expect(reglaDesdeFormulario({ condicion: 'cita_proxima', demora_minutos: '1441', accion: 'notificar_usuario' }).errores.demora_minutos).toBeDefined();
  });
});

describe('endpoints de gestión', () => {
  it('usan los métodos y rutas del backend', async () => {
    const llamadas = [];
    const reg = (m) => async (p, b) => { llamadas.push([m, p, b]); return {}; };
    const ep = createEndpoints({ get: reg('GET'), post: reg('POST'), patch: reg('PATCH'), put: reg('PUT'), del: reg('DELETE') });
    await ep.updateMedication('u', 'm', { nombre: 'X' });
    await ep.deactivateMedication('u', 'm');
    await ep.updateAppointment('u', 'c', { titulo: 'Y' });
    await ep.cancelAppointment('u', 'c');
    await ep.escalationRules('u');
    await ep.createEscalationRule('u', { condicion: 'toma_omitida' });
    await ep.updateEscalationRule('u', 'r', { condicion: 'toma_omitida' });
    await ep.deleteEscalationRule('u', 'r');
    expect(llamadas.map(([m, p]) => `${m} ${p}`)).toEqual([
      'PATCH /reminders/users/u/medications/m',
      'DELETE /reminders/users/u/medications/m',
      'PATCH /reminders/users/u/appointments/c',
      'DELETE /reminders/users/u/appointments/c',
      'GET /notifications/users/u/escalation-rules',
      'POST /notifications/users/u/escalation-rules',
      'PUT /notifications/users/u/escalation-rules/r',
      'DELETE /notifications/users/u/escalation-rules/r',
    ]);
  });
});
