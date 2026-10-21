// Perfil de accesibilidad en el teléfono (Fase 8.1): offline-first.
//
// - El nivel se guarda en sync_meta y se aplica al instante, también sin red.
// - El motor de sync lo concilia con auth (GET/PUT /accessibility-profile).
// - Conflictos SIN comparar relojes de distintas máquinas: se recuerda la última
//   versión del servidor que vio el teléfono (`version_servidor`).
//     · Si hay un cambio local pendiente y el servidor no cambió desde entonces,
//       se sube el local.
//     · Si no hay cambio local y el servidor cambió (por ejemplo, el acompañante
//       desde el panel), se adopta el del servidor.
//     · Solo si cambiaron los dos se compara qué fue más reciente (único caso en
//       que se cruzan relojes; un desfase de segundos no importa a esta escala).
// - Si se adopta un nivel distinto que vino de afuera (8.3: el panel del
//   acompañante u otro teléfono), se anota en `cambio_remoto` el nivel anterior,
//   para que "Hoy" lo avise y la persona pueda volver atrás con un toque. Es
//   parte del valor JSON en sync_meta, no una columna. Se borra al elegir o al
//   descartar el aviso.
import { nivelDePerfil, perfilDeNivel } from '@rv/client';
import * as metaRepo from '../db/metaRepo';

export const PERFIL_INICIAL = Object.freeze({
  nivel: 'estandar', ajuste_manual: false, pendiente: false, cambiado_en: null, version_servidor: null, cambio_remoto: null,
});

export async function leer(db) {
  const valor = await metaRepo.leer(db, metaRepo.CLAVES.PERFIL_ACCESIBILIDAD);
  if (!valor) return PERFIL_INICIAL;
  try {
    return { ...PERFIL_INICIAL, ...JSON.parse(valor) };
  } catch {
    return PERFIL_INICIAL;
  }
}

async function guardar(db, perfil) {
  await metaRepo.escribir(db, metaRepo.CLAVES.PERFIL_ACCESIBILIDAD, JSON.stringify(perfil));
  return perfil;
}

// Elección en el teléfono (la persona, o aceptar una sugerencia del motor)
export async function elegir(db, nivel, { ajusteManual, ahora }) {
  const actual = await leer(db);
  return guardar(db, { ...actual, nivel, ajuste_manual: ajusteManual, pendiente: true, cambiado_en: ahora.toISOString(), cambio_remoto: null });
}

// "Así está bien": la persona vio el aviso del cambio de afuera y lo deja
export async function descartarCambioRemoto(db) {
  return guardar(db, { ...(await leer(db)), cambio_remoto: null });
}

// Conciliación con auth. Devuelve el perfil local resultante.
export async function conciliar(db, endpoints) {
  const local = await leer(db);
  const servidor = await endpoints.perfilAccesibilidad();
  const cambioServidor = servidor.updated_at !== local.version_servidor;

  const subirLocal = local.pendiente && (!cambioServidor || local.version_servidor === null
    || new Date(local.cambiado_en) >= new Date(servidor.updated_at));
  if (subirLocal) {
    const guardado = await endpoints.guardarPerfilAccesibilidad(perfilDeNivel(local.nivel, { ajusteManual: local.ajuste_manual }));
    return guardar(db, { ...local, pendiente: false, version_servidor: guardado.updated_at });
  }
  // El del servidor (sin cambio local, o el del servidor es más reciente).
  // En el primer sync (version_servidor null) no se avisa: es el punto de partida.
  const nivel = nivelDePerfil(servidor);
  const deAfuera = cambioServidor && local.version_servidor !== null && nivel !== local.nivel;
  return guardar(db, {
    nivel,
    ajuste_manual: Boolean(servidor.ajuste_manual),
    pendiente: false,
    cambiado_en: local.cambiado_en,
    version_servidor: servidor.updated_at,
    cambio_remoto: deAfuera ? { anterior: local.nivel } : local.cambio_remoto,
  });
}
