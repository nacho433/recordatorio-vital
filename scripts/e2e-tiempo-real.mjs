// Prueba e2e del tiempo real (Fase 4.4) contra el sistema levantado en Docker.
// Uso: node scripts/e2e-tiempo-real.mjs
// 1. Un adulto confirma una toma por la API → el cuidador la recibe en vivo.
// 2. Un cuidador sin vínculo no puede suscribirse.
// 3. Una toma vencida → toma_omitida en vivo y aviso al cuidador (notifications.enviada).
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
  const data = res.status === 204 ? null : await res.json();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(data)}`);
  return data;
}

const registrar = (nombre, rol, alias) => api('/auth/register', {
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

function esperarEvento(s, tipo, ms = 90000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`no llegó ${tipo} en ${ms / 1000} s`)), ms);
    s.on('evento', (e) => { if (e.tipo === tipo) { clearTimeout(t); resolve(e); } });
  });
}

function ok(cond, texto) {
  console.log(`${cond ? '  ✓' : '  ✗'} ${texto}`);
  if (!cond) fallas += 1;
}

const psql = (sql) => execSync(`docker compose exec -T postgres psql -U rv_user -d recordatorio_vital -tAc "${sql}"`).toString().trim();

console.log('== Preparación: adulto, cuidador vinculado y cuidador ajeno');
const rosa = await registrar('Rosa Vivo', 'adulto_mayor', 'rosa');
const juan = await registrar('Juan Vivo', 'cuidador', 'juan');
const ajeno = await registrar('Ajeno Vivo', 'cuidador', 'ajeno');
const inv = await api('/relationships', { method: 'POST', token: juan.accessToken, body: { adulto_mayor_email: rosa.user.email } });
await api(`/relationships/${inv.id}/accept`, { method: 'POST', token: rosa.accessToken, body: {} });
await api(`/reminders/users/${rosa.user.id}/medications`, {
  method: 'POST', token: rosa.accessToken, body: { nombre: 'Enalapril', horarios: [{ hora: '08:00' }, { hora: '20:00' }] },
});

console.log('== 1. Confirmación en vivo');
const panel = await conectar(juan.accessToken);
const sus = await suscribir(panel, rosa.user.id);
ok(sus.ok === true, 'el cuidador vinculado se suscribe a Rosa');
const desde = new Date(Date.now() - 12 * 3600e3).toISOString();
const hasta = new Date(Date.now() + 48 * 3600e3).toISOString();
const feed = await api(`/reminders/users/${rosa.user.id}/feed?from=${desde}&to=${hasta}`, { token: rosa.accessToken });
const [primera, segunda] = feed;
const llegaConfirmada = esperarEvento(panel, 'reminders.toma_confirmada', 15000);
await api(`/reminders/users/${rosa.user.id}/instances/${primera.id}/confirm`, { method: 'POST', token: rosa.accessToken, body: { canal: 'toque' } });
const conf = await llegaConfirmada;
ok(conf.adulto_id === rosa.user.id && conf.instance_id === primera.id && conf.canal === 'toque', 'llega reminders.toma_confirmada con los datos mínimos');

console.log('== 2. Sin vínculo no hay suscripción');
const intruso = await conectar(ajeno.accessToken);
const rechazo = await suscribir(intruso, rosa.user.id);
ok(rechazo.ok === false && rechazo.error === 'FORBIDDEN', 'un cuidador ajeno recibe FORBIDDEN');
let intrusoRecibio = false;
intruso.on('evento', () => { intrusoRecibio = true; });
await new Promise((r) => {
  conectar('basura').then(() => r(ok(false, 'un token inválido no debería conectar'))).catch(() => r(ok(true, 'un token inválido no conecta')));
});

console.log('== 3. Toma omitida y aviso al cuidador (espera al job de omisión, hasta 90 s)');
const llegaOmitida = esperarEvento(panel, 'reminders.toma_omitida');
const llegaAviso = esperarEvento(panel, 'notifications.enviada');
psql(`UPDATE reminders.reminder_instances SET programado_para = now() - interval '61 minutes' WHERE id = '${segunda.id}'`);
const omit = await llegaOmitida;
ok(omit.instance_id === segunda.id, 'llega reminders.toma_omitida en vivo');
const aviso = await llegaAviso;
ok(aviso.condicion === 'toma_omitida', 'llega notifications.enviada al cuidador (su aviso)');
ok(!intrusoRecibio, 'el cuidador ajeno no recibió ningún evento');

panel.close();
intruso.close();
console.log(fallas ? `\n${fallas} verificación(es) fallaron` : '\nTodo OK');
process.exit(fallas ? 1 : 0);
