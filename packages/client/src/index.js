// @rv/client: lógica de cliente compartida por la app móvil y el panel web.
// JavaScript puro, sin dependencias de plataforma: el almacenamiento (SecureStore
// en el teléfono, sessionStorage en el navegador) y fetch se inyectan.
export { ApiError, createApiClient } from './api/client.js';
export { createEndpoints } from './api/endpoints.js';
export { createSession } from './auth/session.js';
export { createAuthController } from './auth/authController.js';
export { mensajeDeError } from './errores.js';
export {
  validarRegistro, normalizarHora, validarMedicamento, fechaHoraLocalAISO, validarCita,
} from './validaciones.js';
export { formatearFechaCita, tituloDe, textoAvisoCita, aFilaLocal, rangoDelDia, puedeConfirmarse } from './feed/mapeo.js';
export { resumenDelDia } from './feed/resumen.js';
export { RANGOS_LECTURA, validarLecturaManual, lecturaManualDesdeFormulario } from './salud/lecturaManual.js';
export { decodificarPulsoReloj, VERSION_PULSO_RELOJ } from './salud/pulsoReloj.js';
export { lecturaDesdeSamsung, FUENTE_SAMSUNG } from './salud/presionSamsung.js';
export {
  AVISO_RELOJ, AVISO_RELOJ_PANEL, AVISO_VERIFICACION, PARAMETROS_VERIFICACION, verificarLecturaReloj,
} from './salud/verificacionReloj.js';
export { decodificarCaidaReloj, VERSION_CAIDA_RELOJ } from './salud/caidaReloj.js';
export {
  TITULO_MEDICION, VENTANA_MEDICION, lecturaCumpleControl, controlQueCumple, conRegistro, estadoDeMedicion, DIAS_SEMANA,
  controlDesdeFormulario, formularioDeControl, describirControl,
} from './salud/controlPresion.js';
export { separarVinculos, describirAviso } from './cuidador/cuidador.js';
export {
  medicamentoDesdeFormulario, formularioDeMedicamento, citaDesdeFormulario, formularioDeCita, isoAFechaYHoraLocal,
  reglaDesdeFormulario, CATEGORIAS_CITA, CONDICIONES_REGLA, ACCIONES_REGLA, MAX_DEMORA_MINUTOS,
} from './formularios.js';
export {
  UNIDADES_DURACION, MAX_DURACION_DIAS, diasDeDuracion, validarDuracion, fechaFinDeDuracion, fechaLarga,
  fechasDeTratamiento, periodoDeTratamiento, fechaISOLocal,
} from './tratamiento.js';
export { interpretarRespuesta, normalizar as normalizarRespuesta, INTENCIONES } from './voz/interprete.js';
export { TEXTOS_VOZ, TEXTOS_AGENDA } from './voz/textos.js';
export {
  TIPOS as TIPOS_AGENDA, interpretarTipo, interpretarMedicacion, interpretarNombre, combinarMedicacion,
  completarMedicacion, aplicarFranjaMedicacion, interpretarCita, combinarCita, completarCita,
  interpretarHoras, interpretarFecha, interpretarFranja, interpretarConfirmacion, resolverAmbigua,
  describirMedicacion, describirCita, preguntaFranja, horaHablada, fechaHablada, normalizarAgenda,
  FRECUENCIAS_HORAS, MAX_HORARIOS,
} from './voz/agenda.js';
export {
  NIVELES, NIVELES_ORDEN, esNivel, perfilDeNivel, nivelDePerfil, nivelSiguiente,
} from './accesibilidad/niveles.js';
export {
  evaluar as evaluarAccesibilidad, registrarDemora, registrarToqueAccidental, registrarVoz, silenciarDesde,
  fechaLocal, MOTIVOS as MOTIVOS_ACCESIBILIDAD, UMBRALES as UMBRALES_ACCESIBILIDAD,
} from './accesibilidad/reglas.js';
