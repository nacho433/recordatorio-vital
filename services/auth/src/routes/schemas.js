// Esquemas de validación de entrada del servicio auth
const { z, zTimeZone, ROLES, SUPPORT_LEVEL, CONTRAST_LEVEL, DENSITY } = require('@rv/shared');

const email = z.string().trim().toLowerCase().pipe(z.email().max(255));
// bcrypt solo considera los primeros 72 bytes
const password = z.string().min(8).max(72);
const nombre = z.string().trim().min(1).max(200);
const telefono = z.string().trim().max(30);
const fecha = z.iso.date();
const nivelPermiso = z.enum(['lectura', 'gestion_completa']);
const refreshBody = z.strictObject({ refreshToken: z.string().min(10).max(200) });

module.exports = {
  register: z.strictObject({
    nombre_completo: nombre,
    email,
    password,
    // admin no se autoregistra
    rol: z.enum([ROLES.ADULTO_MAYOR, ROLES.CUIDADOR]),
    fecha_nacimiento: fecha.optional(),
    telefono: telefono.optional(),
    zona_horaria: zTimeZone.optional(),
  }),
  login: z.strictObject({ email, password: z.string().min(1).max(72) }),
  refresh: refreshBody,
  updateMe: z.strictObject({
    nombre_completo: nombre.optional(),
    fecha_nacimiento: fecha.optional(),
    telefono: telefono.optional(),
    zona_horaria: zTimeZone.optional(),
  }),
  // Fase 8: nivel_contraste y densidad con vocabulario cerrado (las columnas
  // siguen siendo VARCHAR: es validación, no migración)
  accessibilityProfile: z.strictObject({
    nivel_soporte: z.enum(Object.values(SUPPORT_LEVEL)),
    escala_fuente: z.number().min(0.8).max(3),
    nivel_contraste: z.enum(Object.values(CONTRAST_LEVEL)),
    densidad: z.enum(Object.values(DENSITY)),
    ajuste_manual: z.boolean(),
  }),
  idParam: z.object({ id: z.uuid() }),
  userParam: z.object({ userId: z.uuid() }),
  invite: z.strictObject({ adulto_mayor_email: email, nivel_permiso: nivelPermiso.default('lectura') }),
  accept: z.strictObject({ nivel_permiso: nivelPermiso.optional() }),
  changePermission: z.strictObject({ nivel_permiso: nivelPermiso }),
  changeUbicacion: z.strictObject({ puede_ver_ubicacion: z.boolean() }),
  accessQuery: z.object({
    actor: z.uuid(),
    target: z.uuid(),
    need: z.enum(['lectura', 'gestion_completa', 'ubicacion']),
  }),
};
