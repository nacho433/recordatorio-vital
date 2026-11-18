// Acceso a datos: auth.caregiver_relationships
const { getPool } = require('@rv/shared');

const COLUMNS = 'id, adulto_mayor_id, cuidador_id, nivel_permiso, estado, puede_ver_ubicacion, consentimiento_por, consentimiento_en, created_at';

// Crea la invitación; si existía una revocada, la reabre como pendiente.
// Devuelve undefined si ya hay una pendiente o activa.
async function upsertInvitation({ adulto_mayor_id, cuidador_id, nivel_permiso }) {
  const { rows } = await getPool().query(
    `INSERT INTO auth.caregiver_relationships (adulto_mayor_id, cuidador_id, nivel_permiso, estado)
     VALUES ($1, $2, $3, 'pendiente')
     ON CONFLICT (adulto_mayor_id, cuidador_id) DO UPDATE
       SET estado = 'pendiente', nivel_permiso = EXCLUDED.nivel_permiso,
           -- un vínculo reabierto nunca hereda el permiso de ubicación anterior
           puede_ver_ubicacion = false, consentimiento_por = NULL, consentimiento_en = NULL
       WHERE auth.caregiver_relationships.estado = 'revocado'
     RETURNING ${COLUMNS}`,
    [adulto_mayor_id, cuidador_id, nivel_permiso],
  );
  return rows[0];
}

async function findById(id) {
  const { rows } = await getPool().query(`SELECT ${COLUMNS} FROM auth.caregiver_relationships WHERE id = $1`, [id]);
  return rows[0];
}

async function update(id, { estado, nivel_permiso }) {
  const { rows } = await getPool().query(
    `UPDATE auth.caregiver_relationships
        SET estado = COALESCE($2, estado), nivel_permiso = COALESCE($3, nivel_permiso)
      WHERE id = $1 RETURNING ${COLUMNS}`,
    [id, estado ?? null, nivel_permiso ?? null],
  );
  return rows[0];
}

// El teléfono del OTRO participante se incluye solo si el vínculo está activo
// (Fase 6.3: el adulto mayor puede llamar a su acompañante aun sin datos).
// Nunca se devuelve el de una invitación pendiente o revocada.
async function listForUser(userId) {
  const { rows } = await getPool().query(
    `SELECT r.id, r.adulto_mayor_id, a.nombre_completo AS adulto_mayor_nombre,
            r.cuidador_id, c.nombre_completo AS cuidador_nombre,
            CASE WHEN r.estado = 'activo' AND r.adulto_mayor_id = $1 THEN c.telefono END AS cuidador_telefono,
            CASE WHEN r.estado = 'activo' AND r.cuidador_id = $1 THEN a.telefono END AS adulto_mayor_telefono,
            r.nivel_permiso, r.estado, r.created_at,
            r.puede_ver_ubicacion, r.consentimiento_por, r.consentimiento_en, p.nombre_completo AS consentimiento_por_nombre
       FROM auth.caregiver_relationships r
       JOIN auth.users a ON a.id = r.adulto_mayor_id
       JOIN auth.users c ON c.id = r.cuidador_id
       LEFT JOIN auth.users p ON p.id = r.consentimiento_por
      WHERE r.adulto_mayor_id = $1 OR r.cuidador_id = $1
      ORDER BY r.created_at`,
    [userId],
  );
  return rows;
}

async function findActive(adulto_mayor_id, cuidador_id) {
  const { rows } = await getPool().query(
    `SELECT ${COLUMNS} FROM auth.caregiver_relationships
      WHERE adulto_mayor_id = $1 AND cuidador_id = $2 AND estado = 'activo'`,
    [adulto_mayor_id, cuidador_id],
  );
  return rows[0];
}

async function listActiveCaregivers(adulto_mayor_id) {
  const { rows } = await getPool().query(
    `SELECT cuidador_id AS id, nivel_permiso, puede_ver_ubicacion FROM auth.caregiver_relationships
      WHERE adulto_mayor_id = $1 AND estado = 'activo' ORDER BY created_at`,
    [adulto_mayor_id],
  );
  return rows;
}

// Fase 6U.1: permiso de ubicación con la procedencia del cambio (quién y cuándo).
// Revocar el vínculo también lo apaga, con la procedencia de quien revocó.
async function setUbicacion(id, { puede_ver_ubicacion, consentimiento_por }) {
  const { rows } = await getPool().query(
    `UPDATE auth.caregiver_relationships
        SET puede_ver_ubicacion = $2, consentimiento_por = $3, consentimiento_en = now()
      WHERE id = $1 RETURNING ${COLUMNS}`,
    [id, puede_ver_ubicacion, consentimiento_por],
  );
  return rows[0];
}

module.exports = { upsertInvitation, findById, update, listForUser, findActive, listActiveCaregivers, setUbicacion };
