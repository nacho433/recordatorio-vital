// Mensajes de error en lenguaje simple para mostrar en pantalla
export function mensajeDeError(err) {
  if (!err) return null;
  if (err.isNetwork) return 'No hay conexión. Revisá internet e intentá de nuevo.';
  switch (err.code) {
    case 'INVALID_CREDENTIALS': return 'El email o la contraseña no son correctos.';
    case 'CONFLICT': return err.message || 'Ya existe un registro con esos datos.';
    case 'VALIDATION_ERROR': {
      const primero = err.details?.[0];
      return primero ? `Revisá el dato "${primero.campo.split('.').pop()}".` : 'Revisá los datos ingresados.';
    }
    case 'RATE_LIMITED': return 'Demasiados intentos. Esperá un minuto e intentá de nuevo.';
    case 'SESSION_EXPIRED': return 'Tu sesión venció. Volvé a ingresar.';
    case 'FORBIDDEN': return 'No tenés permiso para hacer esto.';
    case 'NOT_FOUND': return err.message || 'No se encontró lo que buscabas.';
    default: return 'Ocurrió un problema. Intentá de nuevo en un rato.';
  }
}
