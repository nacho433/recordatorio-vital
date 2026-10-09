import { manejarRespuesta } from '../respuestas';
import { ACCION_CONFIRMAR } from '../alarmas';
import { textoEstadoSync } from '../../feed/EstadoSync';

const respuesta = (actionIdentifier, data) => ({ actionIdentifier, notification: { request: { content: { data } } } });

describe('respuesta a la notificación', () => {
  it('"Ya la tomé" confirma la instancia', async () => {
    const motor = { confirmar: jest.fn().mockResolvedValue(true) };
    expect(await manejarRespuesta(respuesta(ACCION_CONFIRMAR, { instanciaId: 'i1' }), motor)).toBe(true);
    expect(motor.confirmar).toHaveBeenCalledWith('i1', 'toque');
  });

  it('tocar la notificación (abrir la app) no confirma nada', async () => {
    const motor = { confirmar: jest.fn() };
    expect(await manejarRespuesta(respuesta('expo.modules.notifications.actions.DEFAULT', { instanciaId: 'i1' }), motor)).toBe(false);
    expect(motor.confirmar).not.toHaveBeenCalled();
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
});
