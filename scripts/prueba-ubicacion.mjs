// Fase 6U.4a: prueba de confiabilidad de la respuesta en segundo plano (A52).
// Hace pedidos de ubicación como el acompañante y mide cuánto tarda el teléfono
// en responder: respondido_en − solicitado_en, que registra health.
//
// Uso (con el backend levantado y el teléfono con sesión de la persona):
//   RV_CUIDADOR_EMAIL=... RV_CUIDADOR_PASSWORD=... node scripts/prueba-ubicacion.mjs
// Variables:
//   RV_API_URL                 gateway (por defecto http://localhost:3000)
//   RV_CUIDADOR_EMAIL/PASSWORD credenciales de la cuenta de prueba del acompañante
//                              (solo por entorno: nunca en el repositorio ni en el chat)
//   RV_ADULTO_ID               persona a consultar (si no, la única con el permiso)
//   RV_PRUEBA_PEDIDOS          cantidad de pedidos (por defecto 6)
//   RV_PRUEBA_INTERVALO_MIN    minutos entre pedidos (por defecto 5; mínimo 3, por
//                              el límite de 1 pedido cada 2 min por acompañante)
//   RV_PRUEBA_ESPERA_S         cuánto esperar cada respuesta (por defecto 300)
//   RV_PRUEBA_ACTIVAR_PERMISO=1  si el acompañante tiene gestion_completa y el
//                              permiso está apagado, lo activa (queda registrado
//                              como consentimiento dado por él)
//   RV_PRUEBA_ESCENARIO        etiqueta libre para la salida (p. ej. "cerrada-doze")
//
// Nunca imprime coordenadas: solo tiempos y estados. Cada pedido le muestra a la
// persona el aviso "X consultó tu ubicación", como en el uso real.
// La salida termina con una línea CSV por pedido para la tabla de la fila 4h.

const G = process.env.RV_API_URL || 'http://localhost:3000';
const EMAIL = process.env.RV_CUIDADOR_EMAIL;
const PASSWORD = process.env.RV_CUIDADOR_PASSWORD;
const PEDIDOS = Number(process.env.RV_PRUEBA_PEDIDOS || 6);
const INTERVALO_MIN = Math.max(3, Number(process.env.RV_PRUEBA_INTERVALO_MIN || 5));
const ESPERA_S = Number(process.env.RV_PRUEBA_ESPERA_S || 300);
const ESCENARIO = process.env.RV_PRUEBA_ESCENARIO || 'sin-etiqueta';
const UMBRAL_S = 60; // lo que espera el panel antes de mostrar la última conocida

if (!EMAIL || !PASSWORD) {
  console.error('Faltan RV_CUIDADOR_EMAIL y RV_CUIDADOR_PASSWORD (variables de entorno).');
  process.exit(2);
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${G}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${data?.error?.code ?? ''}`);
  return data;
}

// Un login por pedido: la prueba dura más que el access token
const token = async () => (await api('/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } })).accessToken;

async function elegirPersona(t) {
  const vinculos = (await api('/relationships', { token: t })).filter((r) => r.estado === 'activo');
  const candidatos = process.env.RV_ADULTO_ID
    ? vinculos.filter((r) => r.adulto_mayor_id === process.env.RV_ADULTO_ID)
    : vinculos;
  if (candidatos.length === 0) throw new Error('No hay un vínculo activo con esa persona.');
  const conPermiso = candidatos.filter((r) => r.puede_ver_ubicacion);
  if (conPermiso.length === 1 || (process.env.RV_ADULTO_ID && conPermiso.length)) return conPermiso[0];
  if (conPermiso.length > 1) throw new Error('Hay varias personas con el permiso: indicá RV_ADULTO_ID.');

  const rel = candidatos.length === 1 ? candidatos[0] : null;
  if (rel && process.env.RV_PRUEBA_ACTIVAR_PERMISO === '1' && rel.nivel_permiso === 'gestion_completa') {
    await api(`/relationships/${rel.id}/ubicacion`, { method: 'PUT', token: t, body: { puede_ver_ubicacion: true } });
    console.log('Permiso de ubicación activado por el acompañante (gestion_completa).');
    return { ...rel, puede_ver_ubicacion: true };
  }
  throw new Error('El acompañante no tiene el permiso "Puede ver mi ubicación". Activalo (o usá RV_PRUEBA_ACTIVAR_PERMISO=1 con gestion_completa).');
}

async function medirUno(adultoId, n) {
  const t = await token();
  const pedido = await api(`/salud/users/${adultoId}/ubicacion/pedidos`, { method: 'POST', token: t, body: {} });
  const inicio = Date.now();
  process.stdout.write(`#${n} pedido ${pedido.id.slice(0, 8)} ${pedido.solicitado_en} … `);
  let estado = pedido;
  let estadoA60 = null;
  while ((Date.now() - inicio) / 1000 < ESPERA_S) {
    await esperar(3000);
    estado = (await api(`/salud/users/${adultoId}/ubicacion?pedido_id=${pedido.id}`, { token: t })).pedido;
    if (estadoA60 === null && (Date.now() - inicio) / 1000 >= UMBRAL_S) estadoA60 = estado.estado;
    if (estado.respondido_en) break;
  }
  const latencia = estado.respondido_en ? (Date.parse(estado.respondido_en) - Date.parse(estado.solicitado_en)) / 1000 : null;
  if (estadoA60 === null) estadoA60 = estado.estado;
  console.log(latencia === null ? `sin respuesta en ${ESPERA_S} s` : `respondido en ${latencia.toFixed(1)} s`);
  return { n, pedido: pedido.id.slice(0, 8), solicitado_en: estado.solicitado_en, respondido_en: estado.respondido_en, latencia, a_tiempo: latencia !== null && latencia <= UMBRAL_S };
}

function mediana(xs) {
  if (!xs.length) return null;
  const o = [...xs].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
}

const rel = await elegirPersona(await token());
console.log(`Escenario "${ESCENARIO}": ${PEDIDOS} pedidos cada ${INTERVALO_MIN} min a ${rel.adulto_mayor_nombre}, espera máx. ${ESPERA_S} s.`);
console.log('Registrá en el teléfono el estado de cada pedido (app cerrada, Doze, ahorro de batería) para la fila 4h.\n');

const resultados = [];
for (let n = 1; n <= PEDIDOS; n += 1) {
  const desde = Date.now();
  try {
    resultados.push(await medirUno(rel.adulto_mayor_id, n));
  } catch (err) {
    console.log(`#${n} falló: ${err.message}`);
    resultados.push({ n, pedido: null, latencia: null, a_tiempo: false, error: err.message });
  }
  if (n < PEDIDOS) await esperar(Math.max(0, INTERVALO_MIN * 60000 - (Date.now() - desde)));
}

const respondidos = resultados.filter((r) => r.latencia !== null);
const aTiempo = resultados.filter((r) => r.a_tiempo).length;
const med = mediana(respondidos.map((r) => r.latencia));
console.log('\nResumen');
console.log(`  respondidos: ${respondidos.length}/${resultados.length}`);
console.log(`  en ≤ ${UMBRAL_S} s: ${aTiempo}/${resultados.length}`);
console.log(`  mediana: ${med === null ? '—' : `${med.toFixed(1)} s`}; máximo: ${respondidos.length ? `${Math.max(...respondidos.map((r) => r.latencia)).toFixed(1)} s` : '—'}`);
console.log('\nCSV');
console.log('escenario,n,pedido,solicitado_en,respondido_en,latencia_s,a_tiempo');
for (const r of resultados) {
  console.log([ESCENARIO, r.n, r.pedido ?? '', r.solicitado_en ?? '', r.respondido_en ?? '', r.latencia?.toFixed(1) ?? '', r.a_tiempo ? 1 : 0].join(','));
}
