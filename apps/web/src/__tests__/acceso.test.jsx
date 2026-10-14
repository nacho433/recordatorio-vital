import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@rv/client';
import { CUIDADOR, crearControlador, renderPanel } from '../testing/render';

const TOKENS = { accessToken: 'a1', refreshToken: 'r1', user: CUIDADOR };

describe('acceso al panel', () => {
  it('sin sesión, cualquier ruta lleva al login', async () => {
    const { controller } = crearControlador();
    renderPanel('/alertas', controller);
    expect(await screen.findByRole('heading', { name: 'Recordatorio Vital' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
  });

  it('login de un cuidador: entra al panel con su nombre y navegación', async () => {
    const { controller, endpoints } = crearControlador({ endpoints: { login: vi.fn().mockResolvedValue(TOKENS) } });
    renderPanel('/login', controller);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Email'), 'Juan@Test.com');
    await user.type(screen.getByLabelText('Contraseña'), 'clave-segura-1');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));

    expect(await screen.findByRole('heading', { name: 'Personas que acompañás' })).toBeInTheDocument();
    expect(endpoints.login).toHaveBeenCalledWith('juan@test.com', 'clave-segura-1');
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument();
    expect(screen.getByText('Juan Pérez')).toBeInTheDocument();
  });

  it('credenciales incorrectas: mensaje claro y sigue en el login', async () => {
    const { controller } = crearControlador({
      endpoints: { login: vi.fn().mockRejectedValue(new ApiError(401, 'INVALID_CREDENTIALS', 'x')) },
    });
    renderPanel('/login', controller);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Email'), 'juan@test.com');
    await user.type(screen.getByLabelText('Contraseña'), 'mala');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('El email o la contraseña no son correctos.');
  });

  it('con sesión guardada entra directo (la misma restauración que la app)', async () => {
    const { controller } = crearControlador({ usuarioGuardado: CUIDADOR });
    renderPanel('/', controller);
    expect(await screen.findByRole('heading', { name: 'Personas que acompañás' })).toBeInTheDocument();
  });

  it('un adulto mayor no usa el panel: se le indica la app', async () => {
    const { controller } = crearControlador({ usuarioGuardado: { id: 'a1', rol: 'adulto_mayor', nombre_completo: 'Rosa' } });
    renderPanel('/', controller);
    expect(await screen.findByRole('heading', { name: 'Este panel es para quienes acompañan' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('salir cierra la sesión y vuelve al login', async () => {
    const { controller, store } = crearControlador({ usuarioGuardado: CUIDADOR });
    renderPanel('/', controller);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Salir' }));
    expect(await screen.findByLabelText('Email')).toBeInTheDocument();
    expect(store.m.size).toBe(0);
  });

  it('registro: crea siempre una cuenta de cuidador', async () => {
    const { controller, endpoints } = crearControlador({ endpoints: { register: vi.fn().mockResolvedValue(TOKENS) } });
    renderPanel('/registro', controller);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Nombre y apellido'), 'Juan Pérez');
    await user.type(screen.getByLabelText('Email'), 'juan@test.com');
    await user.type(screen.getByLabelText('Contraseña (mínimo 8 caracteres)'), 'clave-segura-1');
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(await screen.findByRole('heading', { name: 'Personas que acompañás' })).toBeInTheDocument();
    expect(endpoints.register).toHaveBeenCalledWith(expect.objectContaining({ rol: 'cuidador', email: 'juan@test.com' }));
  });

  it('registro: valida antes de enviar', async () => {
    const { controller, endpoints } = crearControlador();
    renderPanel('/registro', controller);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Crear cuenta' }));
    expect(screen.getByText('Escribí tu nombre.')).toBeInTheDocument();
    expect(endpoints.register).not.toHaveBeenCalled();
  });

  it('ruta inexistente dentro del panel', async () => {
    const { controller } = crearControlador({ usuarioGuardado: CUIDADOR });
    renderPanel('/no-existe', controller);
    expect(await screen.findByRole('heading', { name: 'No encontramos esa página' })).toBeInTheDocument();
  });
});
