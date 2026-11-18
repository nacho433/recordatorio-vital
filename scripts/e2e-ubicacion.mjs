// Prueba e2e de la ubicación del teléfono (Fase 6U) contra el sistema levantado en Docker.
// Uso: node scripts/e2e-ubicacion.mjs
// El "teléfono" se simula por la API (la respuesta real con la app cerrada se
// mide en el A52: docs/fase-6u-ubicacion.md §6 bis). Recorre:
// 1. Consentimiento dado por un acompañante con gestion_completa, con su procedencia.
// 2. Pedido a demanda → notifications lo procesa → respuesta → "pedido respondido"
//    en vivo SOLO para quien tiene el permiso; el lector no recibe ni el metadato.
// 3. El lector no puede pedir ni consultar (403).
// 4. Caída sin ubicación → pedido automático → la respuesta completa la caída,
//    que también ve el lector (excepción de emergencia).
// 5. La persona revoca → 403 al instante. Nunca se imprimen coordenadas.
import { execSync } from 'node:child_process';
import { io } from 'socket.io-client';

const G = process.env.RV_API_URL || 'http://localhost:3000';
const sufijo = Date.now();
let fallas = 0;

async function api(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${G}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { status: res.status, data };
}
async function ok200(path, opciones) {
  const r = await api(path, opciones);
  if (r.status >= 300) throw new Error(`${opciones?.method ?? 'GET'} ${path} → ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

function ok(cond, texto) {
  console.log(`${cond ? '  ✓' : '  ✗'} ${texto}`);
  if (!cond) fallas += 1;
}

const registrar = (nombre, rol, alias) => ok200('/auth/register', {
  method: 'POST', body: { nombre_completo: nombre, email: `${alias}.${sufijo}@e2e.com`, password: 'clave-segura-1', rol },
});

function conectar(token) {
  return new Promise((resolve, reject) => {
    const s = io(G, { auth: { token }, transports: ['websocket'], reconnection: false });
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
}
const suscribir = (s, adultoId) => new Promise((r) => s.emit('suscribir', { adultoId }, r));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
function recibidos(s) {
  const lista = [];
  s.on('evento', (e) => lista.push(e));
  return lista;
}
async function hasta(cond, ms = 15000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    if (await cond()) return true;
    await esperar(300);
  }
  return false;
}
const redisExiste = (clave) => execSync(`docker compose exec -T redis redis-cli EXISTS ${clave}`).toString().trim() === '1';

console.log('Fase 6U: ubicación del teléfono');
const rosa = await registrar('Rosa E2E', 'adulto_mayor', 'rosa.ubic');
const juan = await registrar('Juan E2E', 'cuidador', 'juan.ubic');
const ana = await registrar('Ana E2E', 'cuidador', 'ana.ubic');
for (const [c, nivel] of [[juan, 'gestion_completa'], [ana, 'lectura']]) {
  const inv = await ok200('/relationships', { method: 'POST', token: c.accessToken, body: { adulto_mayor_email: rosa.user.email } });
  await ok200(`/relationships/${inv.id}/accept`, { method: 'POST', token: rosa.accessToken, body: { nivel_permiso: nivel } });
}
const relDe = async (c) => (await ok200('/relationships', { token: c.accessToken })).find((r) => r.adulto_mayor_id === rosa.user.id);
const relJuan = await relDe(juan);

// 1. Consentimiento como apoyo, con procedencia
ok((await api(`/relationships/${(await relDe(ana)).id}/ubicacion`, { method: 'PUT', token: ana.accessToken, body: { puede_ver_ubicacion: true } })).status === 403,
  'un acompañante de solo lectura no puede activar el permiso');
await ok200(`/relationships/${relJuan.id}/ubicacion`, { method: 'PUT', token: juan.accessToken, body: { puede_ver_ubicacion: true } });
const vistaRosa = (await ok200('/relationships', { token: rosa.accessToken })).find((r) => r.id === relJuan.id);
ok(vistaRosa.puede_ver_ubicacion && vistaRosa.consentimiento_por === juan.user.id && vistaRosa.consentimiento_por_nombre === 'Juan E2E',
  'la persona ve que lo activó Juan, como apoyo');

// 2. Pedido a demanda y tiempo real
const sJuan = await conectar(juan.accessToken);
const sAna = await conectar(ana.accessToken);
await suscribir(sJuan, rosa.user.id);
ok((await suscribir(sAna, rosa.user.id)).ok === true, 'el lector está en la sala de la persona');
const evJuan = recibidos(sJuan);
const evAna = recibidos(sAna);

const pedido = await ok200(`/salud/users/${rosa.user.id}/ubicacion/pedidos`, { method: 'POST', token: juan.accessToken, body: {} });
ok(pedido.estado === 'pendiente' && pedido.motivo === 'pedido', 'Juan pide la ubicación');
ok(await hasta(() => redisExiste(`rv:notifications:ubicacion:${pedido.id}`)), 'notifications procesó el pedido (push de datos y aviso a la persona)');

await ok200('/salud/ubicacion', {
  method: 'POST', token: rosa.accessToken,
  body: { ubicacion: { lat: -34.6037, lon: -58.3816 }, obtenida_en: new Date().toISOString(), pedido_id: pedido.id },
});
ok(await hasta(() => evJuan.some((e) => e.tipo === 'health.ubicacion_lista' && e.pedido_id === pedido.id)), 'Juan recibe "pedido respondido" en vivo');
const evento = evJuan.find((e) => e.tipo === 'health.ubicacion_lista');
ok(evento && !('lat' in evento) && !JSON.stringify(evento).includes('-34.6'), 'el evento en vivo no lleva coordenadas');
await esperar(2000);
ok(!evAna.some((e) => e.tipo === 'health.ubicacion_lista'), 'el lector no recibe ni el metadato');
const consulta = await ok200(`/salud/users/${rosa.user.id}/ubicacion?pedido_id=${pedido.id}`, { token: juan.accessToken });
ok(consulta.pedido.estado === 'respondido' && consulta.ubicacion?.origen === 'pedido', 'Juan consulta la posición respondida');

// 3. El lector no pide ni consulta
ok((await api(`/salud/users/${rosa.user.id}/ubicacion/pedidos`, { method: 'POST', token: ana.accessToken, body: {} })).status === 403, 'el lector no puede pedir (403)');
ok((await api(`/salud/users/${rosa.user.id}/ubicacion`, { token: ana.accessToken })).status === 403, 'el lector no puede consultar (403)');

// 4. Caída sin ubicación: pedido automático y excepción de emergencia
const caida = await ok200('/salud/caidas', { method: 'POST', token: rosa.accessToken, body: { detectado_en: new Date().toISOString() } });
ok(Boolean(caida.pedido_ubicacion_id), 'la caída sin ubicación devuelve el pedido automático (U8)');
await ok200('/salud/ubicacion', {
  method: 'POST', token: rosa.accessToken,
  body: { ubicacion: { lat: -34.61, lon: -58.41 }, obtenida_en: new Date().toISOString(), pedido_id: caida.pedido_ubicacion_id },
});
const caidasAna = await ok200(`/salud/users/${rosa.user.id}/caidas`, { token: ana.accessToken });
ok(caidasAna.find((c) => c.id === caida.id)?.ubicacion != null, 'el lector ve la ubicación de la caída (excepción de emergencia)');
const auditoria = await ok200(`/salud/users/${rosa.user.id}/ubicacion/pedidos`, { token: rosa.accessToken });
ok(auditoria.length === 2 && auditoria.some((p) => p.motivo === 'caida') && auditoria.some((p) => p.solicitado_por === juan.user.id),
  'la persona ve quién consultó su ubicación y la caída');

// 5. Revocación al instante
await ok200(`/relationships/${relJuan.id}/ubicacion`, { method: 'PUT', token: rosa.accessToken, body: { puede_ver_ubicacion: false } });
ok((await api(`/salud/users/${rosa.user.id}/ubicacion`, { token: juan.accessToken })).status === 403, 'revocado por la persona: 403 al instante');

sJuan.close();
sAna.close();
console.log(fallas === 0 ? '\nE2E ubicación: OK' : `\nE2E ubicación: ${fallas} falla(s)`);
process.exit(fallas === 0 ? 0 : 1);
