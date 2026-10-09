// Pantalla inicial según el estado de la sesión y el rol
export function destinoPara({ status, user }) {
  if (status === 'loading') return null;
  if (status === 'signedOut') return '/login';
  return user.rol === 'cuidador' ? '/personas' : '/hoy';
}
