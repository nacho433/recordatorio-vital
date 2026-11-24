// Pantalla inicial según el estado de la sesión y el rol
export function destinoPara({ status, user }) {
  if (status === 'loading') return null;
  if (status === 'signedOut') return '/login';
  return user.rol === 'cuidador' ? '/personas' : '/hoy';
}

// ¿Se puede mostrar un grupo de pantallas de este rol? Mientras la sesión se
// restaura ('loading') hay que ESPERAR, no redirigir: al abrir la app cerrada
// desde la alarma ("Ver cómo prepararme", "Responder con la voz"), redirigir al
// inicio perdía el destino y terminaba en "Hoy" (línea base del A52, 2026-11-24).
export function accesoAlGrupo({ status, user }, rol) {
  if (status === 'loading') return 'esperar';
  if (status !== 'signedIn' || user?.rol !== rol) return 'salir';
  return 'entrar';
}
