const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { app, setup, reset, closePool, registerUser, bearer, internal } = require('./helpers');

before(setup);
beforeEach(reset);
after(closePool);

async function invite(cuidador, adulto, nivel_permiso) {
  return request(app).post('/relationships').set(bearer(cuidador.accessToken))
    .send({ adulto_mayor_email: adulto.user.email, ...(nivel_permiso && { nivel_permiso }) });
}

async function access(actor, target, need) {
  const res = await request(app).get('/internal/access').set(internal)
    .query({ actor: actor.user.id, target: target.user.id, need });
  assert.equal(res.status, 200);
  return res.body.allowed;
}

test('flujo: el cuidador invita, el adulto acepta y ambos ven el vínculo', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor' });
  const cuidador = await registerUser({ rol: 'cuidador' });

  const inv = await invite(cuidador, adulto);
  assert.equal(inv.status, 201);
  assert.equal(inv.body.estado, 'pendiente');
  assert.equal(inv.body.nivel_permiso, 'lectura');

  const acc = await request(app).post(`/relationships/${inv.body.id}/accept`).set(bearer(adulto.accessToken))
    .send({ nivel_permiso: 'gestion_completa' });
  assert.equal(acc.status, 200);
  assert.equal(acc.body.estado, 'activo');
  assert.equal(acc.body.nivel_permiso, 'gestion_completa');

  for (const u of [adulto, cuidador]) {
    const list = await request(app).get('/relationships').set(bearer(u.accessToken));
    assert.equal(list.body.length, 1);
    assert.equal(list.body[0].cuidador_nombre, cuidador.user.nombre_completo);
  }
});

test('teléfono del otro participante: solo con el vínculo activo', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor', telefono: '+54 11 4444-0000' });
  const cuidador = await registerUser({ rol: 'cuidador', telefono: '+54 11 5555-1111' });
  const lista = async (u) => (await request(app).get('/relationships').set(bearer(u.accessToken))).body[0];

  const inv = await invite(cuidador, adulto);
  // invitación pendiente: nadie ve el teléfono del otro
  assert.equal((await lista(adulto)).cuidador_telefono, null);
  assert.equal((await lista(cuidador)).adulto_mayor_telefono, null);

  await request(app).post(`/relationships/${inv.body.id}/accept`).set(bearer(adulto.accessToken)).send({});
  const vistaAdulto = await lista(adulto);
  assert.equal(vistaAdulto.cuidador_telefono, '+54 11 5555-1111');
  assert.equal(vistaAdulto.adulto_mayor_telefono, null); // el propio no hace falta
  assert.equal((await lista(cuidador)).adulto_mayor_telefono, '+54 11 4444-0000');

  await request(app).post(`/relationships/${inv.body.id}/revoke`).set(bearer(adulto.accessToken)).send({});
  assert.equal((await lista(adulto)).cuidador_telefono, null);
});

test('reglas: solo el cuidador invita, solo el adulto acepta, sin duplicados', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor' });
  const cuidador = await registerUser({ rol: 'cuidador' });
  const otroAdulto = await registerUser({ rol: 'adulto_mayor' });

  // un adulto mayor no puede invitar
  assert.equal((await invite(adulto, otroAdulto)).status, 403);
  // no se puede invitar a alguien que no es adulto mayor
  const otroCuidador = await registerUser({ rol: 'cuidador' });
  assert.equal((await invite(cuidador, otroCuidador)).status, 404);

  const inv = await invite(cuidador, adulto);
  assert.equal((await invite(cuidador, adulto)).status, 409);

  // el cuidador no puede autoaceptarse; otro adulto no ve el vínculo
  assert.equal((await request(app).post(`/relationships/${inv.body.id}/accept`).set(bearer(cuidador.accessToken)).send({})).status, 403);
  assert.equal((await request(app).post(`/relationships/${inv.body.id}/accept`).set(bearer(otroAdulto.accessToken)).send({})).status, 404);
});

test('revocar: cualquiera de las partes puede, y se puede volver a invitar', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor' });
  const cuidador = await registerUser({ rol: 'cuidador' });
  const inv = await invite(cuidador, adulto);
  await request(app).post(`/relationships/${inv.body.id}/accept`).set(bearer(adulto.accessToken)).send({});

  const rev = await request(app).post(`/relationships/${inv.body.id}/revoke`).set(bearer(adulto.accessToken));
  assert.equal(rev.body.estado, 'revocado');

  const reinv = await invite(cuidador, adulto);
  assert.equal(reinv.status, 201);
  assert.equal(reinv.body.estado, 'pendiente');
});

test('matriz de acceso (/internal/access)', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor' });
  const lector = await registerUser({ rol: 'cuidador' });
  const gestor = await registerUser({ rol: 'cuidador' });
  const ajeno = await registerUser({ rol: 'cuidador' });
  const revocado = await registerUser({ rol: 'cuidador' });
  const pendiente = await registerUser({ rol: 'cuidador' });

  const accept = async (c, nivel) => {
    const inv = await invite(c, adulto, nivel);
    await request(app).post(`/relationships/${inv.body.id}/accept`).set(bearer(adulto.accessToken)).send({});
    return inv.body.id;
  };
  await accept(lector, 'lectura');
  await accept(gestor, 'gestion_completa');
  const idRev = await accept(revocado, 'gestion_completa');
  await request(app).post(`/relationships/${idRev}/revoke`).set(bearer(revocado.accessToken));
  await invite(pendiente, adulto, 'gestion_completa');

  // el adulto accede a lo suyo
  assert.equal(await access(adulto, adulto, 'gestion_completa'), true);
  // cuidador con lectura: lee pero no escribe
  assert.equal(await access(lector, adulto, 'lectura'), true);
  assert.equal(await access(lector, adulto, 'gestion_completa'), false);
  // cuidador con gestión completa: lee y escribe
  assert.equal(await access(gestor, adulto, 'lectura'), true);
  assert.equal(await access(gestor, adulto, 'gestion_completa'), true);
  // sin vínculo, revocado o pendiente: nada
  for (const c of [ajeno, revocado, pendiente]) {
    assert.equal(await access(c, adulto, 'lectura'), false);
  }
  // el vínculo no es simétrico: el adulto no accede a datos del cuidador
  assert.equal(await access(adulto, lector, 'lectura'), false);
});

test('cambiar permiso: solo el adulto mayor', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor' });
  const cuidador = await registerUser({ rol: 'cuidador' });
  const inv = await invite(cuidador, adulto, 'gestion_completa');
  await request(app).post(`/relationships/${inv.body.id}/accept`).set(bearer(adulto.accessToken)).send({});

  const res = await request(app).patch(`/relationships/${inv.body.id}`).set(bearer(adulto.accessToken))
    .send({ nivel_permiso: 'lectura' });
  assert.equal(res.body.nivel_permiso, 'lectura');
  assert.equal(await access(cuidador, adulto, 'gestion_completa'), false);

  const intento = await request(app).patch(`/relationships/${inv.body.id}`).set(bearer(cuidador.accessToken))
    .send({ nivel_permiso: 'gestion_completa' });
  assert.equal(intento.status, 403);
});

test('internos: exigen token interno y devuelven zona horaria y cuidadores activos', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor', zona_horaria: 'America/Montevideo' });
  const cuidador = await registerUser({ rol: 'cuidador' });
  const inv = await invite(cuidador, adulto);
  await request(app).post(`/relationships/${inv.body.id}/accept`).set(bearer(adulto.accessToken)).send({});

  assert.equal((await request(app).get(`/internal/users/${adulto.user.id}`)).status, 403);

  const res = await request(app).get(`/internal/users/${adulto.user.id}`).set(internal);
  assert.deepEqual(res.body, {
    id: adulto.user.id,
    nombre_completo: adulto.user.nombre_completo,
    rol: 'adulto_mayor',
    zona_horaria: 'America/Montevideo',
    cuidadores: [{ id: cuidador.user.id, nivel_permiso: 'lectura', puede_ver_ubicacion: false }],
  });
});

// --- Fase 8.3: perfil de accesibilidad de la persona acompañada ---

test('perfil de accesibilidad de otra persona: ver con vínculo, cambiar con gestion_completa, y cuenta como manual', async () => {
  const adulto = await registerUser({ rol: 'adulto_mayor' });
  const lector = await registerUser({ rol: 'cuidador' });
  const gestor = await registerUser({ rol: 'cuidador' });
  const ajeno = await registerUser({ rol: 'cuidador' });
  for (const [c, nivel] of [[lector, 'lectura'], [gestor, 'gestion_completa']]) {
    const inv = await invite(c, adulto);
    await request(app).post(`/relationships/${inv.body.id}/accept`).set(bearer(adulto.accessToken)).send({ nivel_permiso: nivel });
  }
  const ruta = `/accessibility-profile/users/${adulto.user.id}`;
  const maximo = { nivel_soporte: 'maximo', escala_fuente: 1.5, nivel_contraste: 'alto', densidad: 'amplia', ajuste_manual: false };

  // ver: con vínculo de lectura sí; sin vínculo, no
  assert.equal((await request(app).get(ruta).set(bearer(lector.accessToken))).body.nivel_soporte, 'estandar');
  assert.equal((await request(app).get(ruta).set(bearer(ajeno.accessToken))).status, 403);

  // cambiar: solo con gestion_completa
  assert.equal((await request(app).put(ruta).set(bearer(lector.accessToken)).send(maximo)).status, 403);
  const cambiado = await request(app).put(ruta).set(bearer(gestor.accessToken)).send(maximo);
  assert.equal(cambiado.status, 200);
  assert.equal(cambiado.body.nivel_soporte, 'maximo');
  assert.equal(cambiado.body.ajuste_manual, true); // desde el panel cuenta como manual aunque pidan false

  // la persona lo ve en su perfil y siempre puede volver a cambiarlo
  const propio = await request(app).get('/accessibility-profile').set(bearer(adulto.accessToken));
  assert.equal(propio.body.nivel_soporte, 'maximo');
  const revertido = await request(app).put('/accessibility-profile').set(bearer(adulto.accessToken))
    .send({ nivel_soporte: 'estandar', escala_fuente: 1, nivel_contraste: 'normal', densidad: 'normal', ajuste_manual: true });
  assert.equal(revertido.status, 200);
  assert.equal(revertido.body.nivel_soporte, 'estandar');
});

test('perfil de accesibilidad de otra persona: valida la entrada', async () => {
  const gestor = await registerUser({ rol: 'cuidador' });
  assert.equal((await request(app).get('/accessibility-profile/users/no-es-uuid').set(bearer(gestor.accessToken))).status, 400);
  assert.equal((await request(app).get('/accessibility-profile/users/00000000-0000-4000-8000-000000000000')).status, 401);
});
