import { manejarRespuesta, rutaDeVoz } from '../respuestas';
import { ACCION_CONFIRMAR, ACCION_VOZ } from '../alarmas';
import { textoEstadoSync } from '../../feed/EstadoSync';

const respuesta = (actionIdentifier, data) => ({ actionIdentifier, notification: { request: { content: { data } } } });

describe('respuesta a la notificación', () => {
  it('"Ya la tomé" confirma la instancia con canal toque', async () => {
    const motor = { confirmar: jest.fn().mockResolvedValue(true) };
    expect(await manejarRespuesta(respuesta(ACCION_CONFIRMAR, { instanciaId: 'i1' }), motor)).toBe('confirmada');
    expect(motor.confirmar).toHaveBeenCalledWith('i1', 'toque');
  });

  it('"Responder con la voz" abre la pantalla de voz de esa toma, sin confirmar', async () => {
    const motor = { confirmar: jest.fn() };
    const r = respuesta(ACCION_VOZ, { instanciaId: 'i1' });
    expect(await manejarRespuesta(r, motor)).toBe('abrir_voz');
    expect(rutaDeVoz(r)).toBe('/voz/i1');
    expect(motor.confirmar).not.toHaveBeenCalled();
  });

  it('tocar la notificación (abrir la app) no confirma nada', async () => {
    const motor = { confirmar: jest.fn() };
    expect(await manejarRespuesta(respuesta('expo.modules.notifications.actions.DEFAULT', { instanciaId: 'i1' }), motor)).toBeNull();
    expect(motor.confirmar).not.toHaveBeenCalled();
  });

  it('una notificación remota (sin instancia) no se maneja acá', async () => {
    expect(await manejarRespuesta(respuesta(ACCION_CONFIRMAR, { notification_id: 'n1' }), { confirmar: jest.fn() })).toBeNull();
  });
});

describe('aviso de sincronización', () => {
  const ahora = new Date('2026-10-10T12:00:00Z');

  it('informa la última sync y las confirmaciones en espera', () => {
    const r = textoEstadoSync({ ultimaSyncOk: '2026-10-10T11:00:00Z', pendientes: 2 }, ahora);
    expect(r.tipo).toBe('ok');
    expect(r.texto).toMatch(/Última sincronización/);
    expect(r.texto).toMatch(/2 confirmaciones esperando conexión/);
  });

  it('si pasó más de un día, pide conectarse', () => {
    const r = textoEstadoSync({ ultimaSyncOk: '2026-10-08T11:00:00Z', pendientes: 0 }, ahora);
    expect(r.tipo).toBe('aviso');
    expect(r.texto).toMatch(/Conectate a internet/);
  });

  it('sin ninguna sync todavía, lo dice', () => {
    expect(textoEstadoSync({ ultimaSyncOk: null, pendientes: 0 }, ahora).texto).toMatch(/Todavía no se pudo sincronizar/);
  });

  it('avisa las mediciones de salud que esperan conexión (presión o pulso)', () => {
    expect(textoEstadoSync({ ultimaSyncOk: '2026-10-10T11:00:00Z', pendientes: 0, lecturasPendientes: 1 }, ahora).texto)
      .toMatch(/1 medición de salud esperando conexión./);
    expect(textoEstadoSync({ ultimaSyncOk: '2026-10-10T11:00:00Z', pendientes: 0, lecturasPendientes: 2 }, ahora).texto)
      .toMatch(/2 mediciones de salud esperando conexión./);
  });
});
