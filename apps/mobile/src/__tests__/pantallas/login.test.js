import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AuthProvider } from '../../auth/AuthContext';
import { ApiError } from '../../api/client';
import Login from '../../app/login';

jest.mock('expo-router', () => {
  const { Text } = require('react-native');
  return {
    Stack: { Screen: () => null },
    Redirect: ({ href }) => <Text>redirect:{href}</Text>,
    Link: ({ children }) => children,
  };
});

function fakeController(signIn) {
  let state = { status: 'signedOut', user: null };
  return {
    getState: () => state,
    subscribe: () => () => {},
    restore: async () => {},
    signIn,
    signUp: jest.fn(),
    signOut: jest.fn(),
    _set: (s) => { state = s; },
  };
}

describe('pantalla de login', () => {
  it('envía email y contraseña', async () => {
    const signIn = jest.fn().mockResolvedValue();
    render(<AuthProvider controller={fakeController(signIn)}><Login /></AuthProvider>);
    fireEvent.changeText(screen.getByLabelText('Email'), 'rosa@test.com');
    fireEvent.changeText(screen.getByLabelText('Contraseña'), 'clave-segura-1');
    fireEvent.press(screen.getByRole('button', { name: 'Ingresar' }));
    await waitFor(() => expect(signIn).toHaveBeenCalledWith('rosa@test.com', 'clave-segura-1'));
  });

  it('muestra un mensaje claro si las credenciales son incorrectas', async () => {
    const signIn = jest.fn().mockRejectedValue(new ApiError(401, 'INVALID_CREDENTIALS', 'x'));
    render(<AuthProvider controller={fakeController(signIn)}><Login /></AuthProvider>);
    fireEvent.changeText(screen.getByLabelText('Email'), 'rosa@test.com');
    fireEvent.changeText(screen.getByLabelText('Contraseña'), 'mala');
    fireEvent.press(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByText('El email o la contraseña no son correctos.')).toBeTruthy();
  });

  it('sin conexión lo dice en lenguaje simple', async () => {
    const signIn = jest.fn().mockRejectedValue(new ApiError(0, 'NETWORK', 'x'));
    render(<AuthProvider controller={fakeController(signIn)}><Login /></AuthProvider>);
    fireEvent.changeText(screen.getByLabelText('Email'), 'rosa@test.com');
    fireEvent.changeText(screen.getByLabelText('Contraseña'), 'x');
    fireEvent.press(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByText(/No hay conexión/)).toBeTruthy();
  });
});
