// Fase 6U.1: permiso "Puede ver mi ubicación" (docs/fase-6u-ubicacion.md, U2 a U4)
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { getPool } = require('@rv/shared');
const { app, setup, reset, closePool, registerUser, bearer, internal } = require('./helpers');

before(setup);
beforeEach(reset);
after(closePool);

// Vínculo activo con el nivel indicado; devuelve su id
async function vincular(adulto, cuidador, nivel_permiso = 'lectura') {
  const inv = await request(app).post('/relationships').set(bearer(cuidador.accessToken))
    .send({ adulto_mayor_email: adulto.user.email });
  await request(app).post(`/relationships/${inv.body.id}/accept`).set(bearer(adulto.accessToken)).send({ nivel_permiso });
  return inv.body.id;
}
const cambiar = (quien, relId, puede_ver_ubicacion) =>
  request(app).put(`/relationships/${relId}/ubicacion`).set(bearer(quien.accessToken)).send({ puede_ver_ubicacion });
const acceso = async (actor, target) => (await request(app).get('/internal/access').set(internal)
  .query({ actor: actor.user.id, target: target.user.id, need: 'ubicacion' })).body.allowed;

test('arranca deshabilitado: un vínculo activo de lectura o gestión no da la ubicación', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor' });
  const gestor = await registerUser({ rol: 'cuidador' });
  await vincular(adulto, gestor, 'gestion_completa');
  assert.equal(await acceso(gestor, adulto), false);
  const [rel] = (await request(app).get('/relationships').set(bearer(adulto.accessToken))).body;
  assert.equal(rel.puede_ver_ubicacion, false);
  assert.equal(rel.consentimiento_por, null);
});

test('la persona lo activa: queda su procedencia y el acceso se habilita solo para ese acompañante', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor' });
  const lector = await registerUser({ rol: 'cuidador' });
  const otro = await registerUser({ rol: 'cuidador' });
  const relId = await vincular(adulto, lector);
  await vincular(adulto, otro);

  const res = await cambiar(adulto, relId, true);
  assert.equal(res.status, 200);
  assert.equal(res.body.puede_ver_ubicacion, true);
  assert.equal(res.body.consentimiento_por, adulto.user.id); // del JWT
  assert.ok(Date.now() - Date.parse(res.body.consentimiento_en) < 60_000);
  assert.equal(await acceso(lector, adulto), true); // independiente de que sea de lectura
  assert.equal(await acceso(otro, adulto), false); // es por acompañante

  // en la lista se ve quién lo activó
  const lista = (await request(app).get('/relationships').set(bearer(lector.accessToken))).body;
  assert.equal(lista[0].consentimiento_por_nombre, adulto.user.nombre_completo);
});

test('un acompañante con gestion_completa lo activa como apoyo; la persona siempre puede revocarlo', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor' });
  const gestor = await registerUser({ rol: 'cuidador' });
  const lector = await registerUser({ rol: 'cuidador' });
  await vincular(adulto, gestor, 'gestion_completa');
  const relLector = await vincular(adulto, lector);

  // el gestor lo activa para otro acompañante de la misma persona
  const activado = await cambiar(gestor, relLector, true);
  assert.equal(activado.status, 200);
  assert.equal(activado.body.consentimiento_por, gestor.user.id); // procedencia: el acompañante, no la persona
  assert.equal(await acceso(lector, adulto), true);

  // la persona lo revoca sin depender de nadie
  const revocado = await cambiar(adulto, relLector, false);
  assert.equal(revocado.status, 200);
  assert.equal(revocado.body.puede_ver_ubicacion, false);
  assert.equal(revocado.body.consentimiento_por, adulto.user.id); // queda quién lo cambió por última vez
  assert.equal(await acceso(lector, adulto), false);
});

test('no pueden cambiarlo: un acompañante con solo lectura (403) ni alguien ajeno (404, sin revelar el vínculo)', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor' });
  const lector = await registerUser({ rol: 'cuidador' });
  const ajeno = await registerUser({ rol: 'cuidador' });
  const relId = await vincular(adulto, lector);
  assert.equal((await cambiar(lector, relId, true)).status, 403); // ni para sí mismo
  assert.equal((await cambiar(ajeno, relId, true)).status, 404);
  assert.equal(await acceso(lector, adulto), false);
});

test('valida la entrada y exige un vínculo activo', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor' });
  const cuidador = await registerUser({ rol: 'cuidador' });
  const inv = await request(app).post('/relationships').set(bearer(cuidador.accessToken))
    .send({ adulto_mayor_email: adulto.user.email });
  assert.equal((await cambiar(adulto, inv.body.id, true)).status, 409); // pendiente
  assert.equal((await cambiar(adulto, inv.body.id, 'sí')).status, 400);
  assert.equal((await request(app).put(`/relationships/${inv.body.id}/ubicacion`).set(bearer(adulto.accessToken))
    .send({ puede_ver_ubicacion: true, consentimiento_por: cuidador.user.id })).status, 400); // la procedencia no viene del cuerpo
  assert.equal((await request(app).put(`/relationships/${inv.body.id}/ubicacion`).send({ puede_ver_ubicacion: true })).status, 401);
});

test('revocar el vínculo apaga el permiso, y reabrirlo no lo hereda', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor' });
  const cuidador = await registerUser({ rol: 'cuidador' });
  const relId = await vincular(adulto, cuidador);
  await cambiar(adulto, relId, true);

  await request(app).post(`/relationships/${relId}/revoke`).set(bearer(cuidador.accessToken)).send({});
  const { rows: [revocado] } = await getPool().query(
    'SELECT puede_ver_ubicacion, consentimiento_por FROM auth.caregiver_relationships WHERE id = $1', [relId]);
  assert.equal(revocado.puede_ver_ubicacion, false);
  assert.equal(revocado.consentimiento_por, cuidador.user.id);
  assert.equal(await acceso(cuidador, adulto), false);

  await vincular(adulto, cuidador); // reinvitado y aceptado
  const [rel] = (await request(app).get('/relationships').set(bearer(adulto.accessToken))).body;
  assert.equal(rel.estado, 'activo');
  assert.equal(rel.puede_ver_ubicacion, false);
  assert.equal(rel.consentimiento_por, null);
});

test('la base rechaza un permiso habilitado sin procedencia', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor' });
  const cuidador = await registerUser({ rol: 'cuidador' });
  const relId = await vincular(adulto, cuidador);
  await assert.rejects(
    getPool().query('UPDATE auth.caregiver_relationships SET puede_ver_ubicacion = true WHERE id = $1', [relId]),
    /caregiver_relationships_consentimiento_check/,
  );
});

test('el usuario interno informa qué acompañantes pueden ver la ubicación', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor' });
  const cuidador = await registerUser({ rol: 'cuidador' });
  const relId = await vincular(adulto, cuidador);
  await cambiar(adulto, relId, true);
  const res = await request(app).get(`/internal/users/${adulto.user.id}`).set(internal);
  assert.deepEqual(res.body.cuidadores, [{ id: cuidador.user.id, nivel_permiso: 'lectura', puede_ver_ubicacion: true }]);
});
