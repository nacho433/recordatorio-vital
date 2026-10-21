// Instancia única de la instrumentación del piloto (Fase 8.2b)
import { getDb } from '../db/database';
import { motor } from '../sync';
import { createEstudio } from './servicio';

export const estudio = createEstudio({
  getDb,
  nivelActual: async () => (await motor.perfilAccesibilidad()).nivel,
});

// Código de acceso de quien supervisa, definido al compilar (fuera del repo).
// Límite honesto: queda dentro de la app compilada; evita la entrada accidental
// de la persona, no es seguridad fuerte. Suficiente para una sesión supervisada.
export const CODIGO_PILOTO = process.env.EXPO_PUBLIC_CODIGO_PILOTO || '';
