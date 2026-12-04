// Test de contrato app ↔ backend: usa el cliente API y los endpoints de la app
// contra el gateway real (docker compose levantado). No corre con `npm test`;
// se ejecuta con `npm run test:contrato`.
import {
  createApiClient, createEndpoints, createSession, aFilaLocal, rangoDelDia, NIVELES_ORDEN, perfilDeNivel, nivelDePerfil,
  RANGOS_LECTURA, lecturaManualDesdeFormulario, validarLecturaManual, lecturaDesdeSamsung, FUENTE_SAMSUNG,
  controlDesdeFormulario, fechaISOLocal, fechaFinDeDuracion,
} from '@rv/client';
import { crearDbDePrueba } from '../testing/sqlJsDb';
import { createMotor } from '../sync/motor';
import * as colaRepo from '../db/colaRepo';
import { createConversacion } from '../voz/conversacion';
import { createAgendaPorVoz } from '../voz/agendaPorVoz';
import { crearGuardadoAgenda } from '../voz/guardarAgenda';
import { citasProximas, rangosAsistente } from '../asistente/contexto';

const BASE = process.env.RV_API_URL || 'http://localhost:3000';
jest.setTimeout(30000);

function memoryStore() {
  const m = new Map();
  return {
    getItemAsync: async (k) => (m.has(k) ? m.get(k) : null),
    setItemAsync: async (k, v) => { m.set(k, v); },
    deleteItemAsync: async (k) => { m.delete(k); },
  };
}

// jest-expo reemplaza el fetch global por un mock: este fetch mínimo sobre
// node:http habla con el gateway real
const http = require('node:http');

function fetchReal(url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({
        ok: res.statusCode < 400,
        status: res.statusCode,
        json: async () => JSON.parse(data),
      }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function cliente() {
  const session = createSession(memoryStore());
  const endpoints = createEndpoints(createApiClient({ baseUrl: BASE, session, fetchImpl: fetchReal }));
  return { session, endpoints };
}

async function registrar(c, rol) {
  const sufijo = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
  const tokens = await c.endpoints.register({
    nombre_completo: rol === 'cuidador' ? 'Juan Contrato' : 'Rosa Contrato',
    email: `${rol}.${sufijo}@contrato.com`,
    password: 'clave-segura-1',
    rol,
    ...(rol === 'cuidador' && { telefono: '+54 11 5555-1111' }),
  });
  await c.session.saveTokens(tokens);
  return tokens.user;
}

describe('contrato app ↔ backend', () => {
  const adulto = cliente();
  const cuidador = cliente();
  let rosa;
  let juan;
  let relId;

  beforeAll(async () => {
    rosa = await registrar(adulto, 'adulto_mayor');
    juan = await registrar(cuidador, 'cuidador');
  });

  it('vínculo: el cuidador invita y el adulto acepta eligiendo el permiso', async () => {
    const inv = await cuidador.endpoints.invite(rosa.email, 'lectura');
    expect(inv.estado).toBe('pendiente');
    const rels = await adulto.endpoints.relationships();
    expect(rels[0].cuidador_nombre).toBe('Juan Contrato');
    relId = inv.id;
    const acc = await adulto.endpoints.acceptRelationship(inv.id, 'lectura');
    expect(acc.estado).toBe('activo');
  });

  it('permiso de ubicación (6U.1): la persona lo da por acompañante, con procedencia; un lector no lo puede tocar', async () => {
    // Juan tiene solo lectura: no puede darse el permiso a sí mismo
    await expect(cuidador.endpoints.cambiarPermisoUbicacion(relId, true)).rejects.toMatchObject({ status: 403 });
    const dado = await adulto.endpoints.cambiarPermisoUbicacion(relId, true);
    expect(dado).toMatchObject({ puede_ver_ubicacion: true, consentimiento_por: rosa.id });
    const [vista] = await cuidador.endpoints.relationships();
    expect(vista).toMatchObject({ puede_ver_ubicacion: true, consentimiento_por_nombre: 'Rosa Contrato' });
    // la persona siempre puede revocarlo
    const quitado = await adulto.endpoints.cambiarPermisoUbicacion(relId, false);
    expect(quitado).toMatchObject({ puede_ver_ubicacion: false, consentimiento_por: rosa.id });
  });

  it('ubicación a pedido (6U.2): con el permiso se pide, el teléfono responde y se consulta; sin permiso, 403', async () => {
    await expect(cuidador.endpoints.pedirUbicacion(rosa.id)).rejects.toMatchObject({ status: 403 });
    await adulto.endpoints.cambiarPermisoUbicacion(relId, true);
    const pedido = await cuidador.endpoints.pedirUbicacion(rosa.id);
    expect(pedido).toMatchObject({ motivo: 'pedido', solicitado_por: juan.id, estado: 'pendiente' });

    // el teléfono responde (en la app lo hará la tarea de fondo, 6U.4)
    const resp = await adulto.endpoints.enviarUbicacion({ lat: -34.6037, lon: -58.3816 }, new Date().toISOString(), pedido.id);
    expect(resp.pedido.estado).toBe('respondido');
    const consulta = await cuidador.endpoints.ubicacion(rosa.id, { pedidoId: pedido.id });
    expect(consulta).toMatchObject({ ubicacion: { lat: -34.6037, lon: -58.3816, origen: 'pedido' }, pedido: { estado: 'respondido' } });

    // la persona ve quién consultó su ubicación
    const auditoria = await adulto.endpoints.pedidosUbicacion(rosa.id);
    expect(auditoria[0]).toMatchObject({ id: pedido.id, solicitado_por: juan.id });

    // revocado, vale al instante (sin caché en el gateway)
    await adulto.endpoints.cambiarPermisoUbicacion(relId, false);
    await expect(cuidador.endpoints.ubicacion(rosa.id)).rejects.toMatchObject({ status: 403 });
  });

  it('ubicación con el motor real (6U.4b): sync solo con permiso (U10) y pedido de la caída sin GPS respondido en primer plano (U8)', async () => {
    let db;
    const POS = { lat: -34.6, lon: -58.38 };
    const motor = createMotor({
      getDb: async () => { db ??= await crearDbDePrueba(); return db; },
      endpoints: adulto.endpoints,
      alarmas: { reprogramar: async (f) => f.length, cancelar: async () => {}, cancelarTodas: async () => {} },
      getUsuario: async () => rosa,
      ubicacion: { posicion: async () => ({ ...POS, obtenida_en: new Date().toISOString() }) },
    });

    // U10: sin nadie con el permiso, el sync no envía la posición
    expect((await motor.sincronizar()).ubicacion).toBe(false);
    // con el permiso (dado por la propia persona), sí: queda como última conocida
    await adulto.endpoints.cambiarPermisoUbicacion(relId, true);
    expect((await motor.sincronizar()).ubicacion).toBe(true);
    expect((await cuidador.endpoints.ubicacion(rosa.id)).ubicacion).toMatchObject({ origen: 'sync', lat: POS.lat });
    const [rel] = (await adulto.endpoints.relationships()).filter((r) => r.id === relId);
    expect(rel).toMatchObject({ puede_ver_ubicacion: true, consentimiento_por: rosa.id });

    // U8: el pedido de ayuda sin GPS trae el pedido automático, y la respuesta en
    // primer plano completa la ubicación de la caída
    const { enviada, pedidoUbicacionId } = await motor.pedirAyuda({});
    expect(enviada).toBe(true);
    expect(pedidoUbicacionId).toEqual(expect.any(String));
    const respuesta = await adulto.endpoints.enviarUbicacion({ lat: -34.61, lon: -58.41 }, new Date().toISOString(), pedidoUbicacionId);
    expect(respuesta.pedido).toMatchObject({ motivo: 'caida', estado: 'respondido' });
    const [caida] = await cuidador.endpoints.caidas(rosa.id);
    expect(caida.ubicacion).toEqual({ lat: -34.61, lon: -58.41 });

    // la auditoría que ve la persona incluye la caída
    expect((await adulto.endpoints.pedidosUbicacion(rosa.id))[0]).toMatchObject({ id: pedidoUbicacionId, motivo: 'caida' });
    await adulto.endpoints.cambiarPermisoUbicacion(relId, false);
  });

  it('carga de remedio y cita, y el feed se mapea a filas locales', async () => {
    await adulto.endpoints.createMedication(rosa.id, { nombre: 'Enalapril', dosis: '10 mg', horarios: [{ hora: '08:00' }, { hora: '20:00' }] });
    await adulto.endpoints.createAppointment(rosa.id, {
      categoria: 'consulta', titulo: 'Cardiólogo', fecha_hora: new Date(Date.now() + 20 * 3600 * 1000).toISOString(),
    });
    const desde = new Date().toISOString();
    const hasta = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
    const feed = await adulto.endpoints.feed(rosa.id, { from: desde, to: hasta });
    const filas = feed.map((i) => aFilaLocal(i, rosa.id, desde));
    expect(filas.some((f) => f.titulo === 'Enalapril 10 mg')).toBe(true);
    expect(filas.some((f) => f.tipo_origen === 'cita' && f.titulo.startsWith('Cardiólogo — '))).toBe(true);
    expect(filas.every((f) => f.programado_para.endsWith('Z'))).toBe(true);

    // listados que usa el panel web (mismo paquete @rv/client)
    const remedios = await adulto.endpoints.medications(rosa.id);
    expect(remedios[0]).toMatchObject({ nombre: 'Enalapril', horarios: [{ hora: '08:00' }, { hora: '20:00' }] });
    const citas = await adulto.endpoints.appointments(rosa.id, { from: desde });
    expect(citas.map((c) => c.titulo)).toEqual(['Cardiólogo']);
  });

  it('motor de sync real: confirmación local que sube al backend con el instante del teléfono', async () => {
    let db;
    const motor = createMotor({
      getDb: async () => { db ??= await crearDbDePrueba(); return db; },
      endpoints: adulto.endpoints,
      alarmas: { reprogramar: async (f) => f.length, cancelar: async () => {}, cancelarTodas: async () => {} },
      getUsuario: async () => rosa,
    });
    const r1 = await motor.sincronizar();
    expect(r1.feedActualizado).toBe(true);
    expect(r1.alarmas).toBeGreaterThan(0);

    const [toma] = (await db.getAllAsync("SELECT id FROM feed_cache WHERE tipo_origen = 'medicacion' ORDER BY programado_para"));
    await motor.confirmar(toma.id);
    await motor.sincronizar();
    expect(await colaRepo.contarPendientes(db)).toBe(0);

    // el backend la tiene confirmada por toque
    const feed = await adulto.endpoints.feed(rosa.id, { from: rangoDelDia().desde, to: new Date(Date.now() + 48 * 3600 * 1000).toISOString() });
    expect(feed.find((i) => i.id === toma.id)).toMatchObject({ estado: 'confirmado', canal_confirmacion: 'toque' });
  });

  it('confirmación por voz: la conversación confirma con canal voz y el backend lo registra', async () => {
    let db;
    const motor = createMotor({
      getDb: async () => { db ??= await crearDbDePrueba(); return db; },
      endpoints: adulto.endpoints,
      alarmas: { reprogramar: async (f) => f.length, cancelar: async () => {}, cancelarTodas: async () => {} },
      getUsuario: async () => rosa,
    });
    await motor.sincronizar();
    const fila = (await db.getAllAsync(
      "SELECT * FROM feed_cache WHERE tipo_origen = 'medicacion' AND estado = 'pendiente' ORDER BY programado_para",
    ))[0];

    // voz simulada: la persona responde "sí, ya la tomé"
    const conversacion = createConversacion({
      tts: { hablar: async () => {}, detener: () => {} },
      stt: {
        disponibilidad: async () => ({ disponible: true, idioma: 'es-AR' }),
        pedirPermiso: async () => true,
        escuchar: async () => ({ alternativas: ['sí, ya la tomé'] }),
        cancelar: () => {},
      },
      confirmar: (id, canal) => motor.confirmar(id, canal),
    });
    expect((await conversacion.iniciar(fila)).fase).toBe('confirmado');
    await motor.sincronizar();

    const feed = await adulto.endpoints.feed(rosa.id, { from: rangoDelDia().desde, to: new Date(Date.now() + 48 * 3600 * 1000).toISOString() });
    expect(feed.find((i) => i.id === fila.id)).toMatchObject({ estado: 'confirmado', canal_confirmacion: 'voz' });
  });

  it('agendar por voz (5b): "cada 8 horas" llega como 3 horarios y el turno con su fecha y hora locales', async () => {
    const voz = (frases) => {
      const guion = frases.map((t) => ({ alternativas: [t] }));
      return {
        tts: { hablar: async () => {}, detener: () => {} },
        stt: {
          disponibilidad: async () => ({ disponible: true, idioma: 'es-US' }),
          pedirPermiso: async () => true,
          escuchar: async () => guion.shift() ?? { alternativas: [] },
          cancelar: () => {},
        },
      };
    };
    const guardado = crearGuardadoAgenda({ endpoints: adulto.endpoints, userId: rosa.id });

    const remedio = createAgendaPorVoz({ ...voz(['medicación', 'Ibuprofeno cada 8 horas desde las 8', 'de la mañana', 'sí']), ...guardado });
    expect((await remedio.iniciar()).fase).toBe('guardado');
    const ibuprofeno = (await adulto.endpoints.medications(rosa.id)).find((m) => m.nombre === 'Ibuprofeno');
    expect(ibuprofeno.horarios.map((h) => h.hora).sort()).toEqual(['00:00', '08:00', '16:00']);

    // la cantidad dicha llega al campo dosis del servidor, no al nombre
    const conDosis = createAgendaPorVoz({ ...voz(['medicación', 'Agregá Pantoprazol, una pastilla, a las ocho de la mañana', 'sí']), ...guardado });
    expect((await conDosis.iniciar()).fase).toBe('guardado');
    const pantoprazol = (await adulto.endpoints.medications(rosa.id)).find((m) => m.nombre === 'Pantoprazol');
    expect(pantoprazol).toMatchObject({ dosis: 'una pastilla' });
    expect(pantoprazol.horarios.map((h) => h.hora)).toEqual(['08:00']);

    // 5c: "por dos semanas" llega con fecha_inicio = hoy y fecha_fin = hoy + 13;
    // "por un día" no genera tomas después de hoy
    const hoy = fechaISOLocal(new Date());
    const dosSemanas = createAgendaPorVoz({ ...voz(['medicación', 'Amoxicilina a las 9 de la noche por dos semanas', 'sí']), ...guardado });
    expect((await dosSemanas.iniciar()).fase).toBe('guardado');
    const amoxicilina = (await adulto.endpoints.medications(rosa.id)).find((m) => m.nombre === 'Amoxicilina');
    expect(amoxicilina.fecha_inicio.slice(0, 10)).toBe(hoy);
    expect(amoxicilina.fecha_fin.slice(0, 10)).toBe(fechaFinDeDuracion(hoy, 2, 'semanas'));
    const unDia = createAgendaPorVoz({ ...voz(['medicación', 'Cefalexina a las 11 de la noche por un día', 'sí']), ...guardado });
    expect((await unDia.iniciar()).fase).toBe('guardado');
    const cefalexina = (await adulto.endpoints.medications(rosa.id)).find((m) => m.nombre === 'Cefalexina');
    const feed48 = await adulto.endpoints.feed(rosa.id, { from: rangoDelDia().desde, to: new Date(Date.now() + 48 * 3600 * 1000).toISOString() });
    const tomasCefalexina = feed48.filter((i) => i.origen_id === cefalexina.id);
    expect(tomasCefalexina.every((i) => fechaISOLocal(new Date(i.programado_para)) === hoy)).toBe(true);

    const turno = createAgendaPorVoz({ ...voz(['turno con el dentista el martes a las 10 de la mañana', 'sí']), ...guardado });
    const fin = await turno.iniciar();
    expect(fin.fase).toBe('guardado');
    const citas = await adulto.endpoints.appointments(rosa.id, { from: new Date().toISOString() });
    const dentista = citas.find((c) => c.titulo === 'Dentista');
    const [a, m, d] = fin.datos.fecha.split('-').map(Number);
    expect(new Date(dentista.fecha_hora).toISOString()).toBe(new Date(a, m - 1, d, 10, 0).toISOString());
    expect(new Date(dentista.fecha_hora).getDay()).toBe(2);
  });

  it('métricas de voz: la conversación las encola, el motor las sube y el resumen respeta los vínculos', async () => {
    let db;
    const motor = createMotor({
      getDb: async () => { db ??= await crearDbDePrueba(); return db; },
      endpoints: adulto.endpoints,
      alarmas: { reprogramar: async (f) => f.length, cancelar: async () => {}, cancelarTodas: async () => {} },
      getUsuario: async () => rosa,
    });
    const stt = (respuestas) => ({
      disponibilidad: async () => ({ disponible: true, idioma: 'es-AR' }),
      pedirPermiso: async () => true,
      escuchar: async () => respuestas.shift(),
      cancelar: () => {},
    });
    const tts = { hablar: async () => {}, detener: () => {} };
    const conversar = (respuestas) => createConversacion({
      tts, stt: stt(respuestas), confirmar: async () => {}, registrarMetrica: (m) => motor.registrarMetricaVoz(m),
    }).iniciar({ id: 'x', titulo: 'Enalapril' });

    await conversar([{ alternativas: ['todavía no'] }]);
    await conversar([{ alternativas: ['banana'] }, { alternativas: ['sí'] }]);
    await motor.sincronizar();
    expect(await db.getFirstAsync('SELECT COUNT(*) AS n FROM interacciones_voz_pendientes WHERE sincronizado = 0')).toEqual({ n: 0 });

    const resumen = await adulto.endpoints.resumenVoz(rosa.id, 30);
    expect(resumen).toMatchObject({ interacciones: 2, reconocidas: 2, negadas: 1, exitosas: 1, intentos_promedio: 1.5 });

    // el cuidador vinculado lo ve; alguien sin vínculo, no
    expect((await cuidador.endpoints.resumenVoz(rosa.id)).interacciones).toBe(2);
    const extraño = cliente();
    await registrar(extraño, 'cuidador');
    await expect(extraño.endpoints.resumenVoz(rosa.id)).rejects.toMatchObject({ status: 403 });
  });

  it('el cuidador con permiso de lectura ve el día de la persona pero no puede cargar', async () => {
    const { desde, hasta } = rangoDelDia();
    await expect(cuidador.endpoints.feed(rosa.id, { from: desde, to: hasta })).resolves.toEqual(expect.any(Array));
    await expect(cuidador.endpoints.createMedication(rosa.id, { nombre: 'X', horarios: [{ hora: '09:00' }] }))
      .rejects.toMatchObject({ status: 403 });
  });

  it('gestión remota del panel: el permiso se aplica en el gateway y las reglas usan la tabla de la Fase 2.5', async () => {
    const regla = { condicion: 'toma_omitida', demora_minutos: 30, accion: 'notificar_cuidadores' };
    // con permiso de lectura: puede ver las reglas, no cambiarlas
    const vista = await cuidador.endpoints.escalationRules(rosa.id);
    expect(vista.propias).toEqual([]);
    expect(vista.globales.length).toBeGreaterThanOrEqual(3);
    await expect(cuidador.endpoints.createEscalationRule(rosa.id, regla)).rejects.toMatchObject({ status: 403 });

    // la persona le da permiso de gestión
    await adulto.endpoints.changePermission(relId, 'gestion_completa');
    // El gateway cachea la decisión de acceso 30 s: se reintenta hasta que vence
    // (antes era una espera fija de 31 s, con un margen tan justo que fallaba a veces)
    let creada;
    for (const limite = Date.now() + 40000; !creada;) {
      try {
        creada = await cuidador.endpoints.createEscalationRule(rosa.id, regla);
      } catch (err) {
        if (err.status !== 403 || Date.now() > limite) throw err;
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    expect(Object.keys(creada).sort()).toEqual(['accion', 'condicion', 'demora_minutos', 'id', 'user_id']);
    expect(creada).toMatchObject({ ...regla, user_id: rosa.id });
    const editada = await cuidador.endpoints.updateEscalationRule(rosa.id, creada.id, { ...regla, demora_minutos: 45 });
    expect(editada.demora_minutos).toBe(45);
    await expect(cuidador.endpoints.createEscalationRule(rosa.id, { ...regla, condicion: 'caida_detectada' }))
      .rejects.toMatchObject({ status: 400 });
    await cuidador.endpoints.deleteEscalationRule(rosa.id, creada.id);

    // remedios y citas desde el panel
    const [remedio] = await cuidador.endpoints.medications(rosa.id);
    const cambiado = await cuidador.endpoints.updateMedication(rosa.id, remedio.id, { dosis: '20 mg', horarios: [{ hora: '09:00', dias_semana: [1, 3, 5] }] });
    expect(cambiado).toMatchObject({ dosis: '20 mg', horarios: [{ hora: '09:00', dias_semana: [1, 3, 5] }] });
    const [cita] = await cuidador.endpoints.appointments(rosa.id);
    expect((await cuidador.endpoints.cancelAppointment(rosa.id, cita.id)).estado).toBe('cancelada');
  }, 60000);

  it('reporte de adherencia por el gateway: días en la zona de la persona y control de acceso', async () => {
    const rep = await cuidador.endpoints.adherencia(rosa.id, 7);
    expect(rep.zona_horaria).toBe('America/Argentina/Buenos_Aires');
    expect(rep.dias).toHaveLength(7);
    expect(rep.dias.at(-1).fecha).toBe(rep.hasta);
    expect(rep.total).toEqual(expect.objectContaining({
      confirmadas: expect.any(Number),
      confirmadas_por_voz: expect.any(Number),
      confirmadas_por_toque: expect.any(Number),
      omitidas: expect.any(Number),
    }));
    // el desglose por canal nunca supera al total de confirmadas
    expect(rep.total.confirmadas_por_voz + rep.total.confirmadas_por_toque).toBeLessThanOrEqual(rep.total.confirmadas);
    // sin vínculo, el gateway lo rechaza
    const extraño = cliente();
    await registrar(extraño, 'cuidador');
    await expect(extraño.endpoints.adherencia(rosa.id, 7)).rejects.toMatchObject({ status: 403 });
  });

  it('registro de dispositivo, historial de alertas y acuse de recibo', async () => {
    const disp = await cuidador.endpoints.registerDevice('android', `token-contrato-${Date.now()}-abcdef`);
    expect(disp.id).toBeDefined();
    const log = await cuidador.endpoints.notificationLog(juan.id);
    expect(Array.isArray(log)).toBe(true);
    await expect(cuidador.endpoints.ackNotification('00000000-0000-4000-8000-000000000000')).rejects.toMatchObject({ status: 404 });
    await cuidador.endpoints.deactivateDevice(disp.id);
  });

  it('salud: lecturas cifradas por el gateway y caída que llega al cuidador por el bus', async () => {
    const medido_en = new Date(Date.now() - 3600 * 1000).toISOString();
    const lote = [lecturaManualDesdeFormulario({ sistolica: '126', diastolica: '81', frecuencia_cardiaca: '68' }, { idOrigen: crypto.randomUUID(), medidoEn: medido_en })];
    expect(await adulto.endpoints.registrarLecturas(lote)).toEqual({ recibidas: 1, nuevas: 1, repetidas: 0 });
    expect((await adulto.endpoints.registrarLecturas(lote)).repetidas).toBe(1);
    const vistas = await cuidador.endpoints.lecturasPresion(rosa.id);
    expect(vistas.lecturas.map((l) => [l.sistolica, l.diastolica, l.frecuencia_cardiaca, l.fuente])).toEqual([[126, 81, 68, 'carga_manual']]);
    expect(vistas.leyenda).toMatch(/cargado a mano.*Samsung Health Monitor.*no reemplazan/);
    await expect(cuidador.endpoints.registrarLecturas(lote)).rejects.toMatchObject({ status: 403 });

    // Botón de ayuda: health publica health.caida_detectada y notifications avisa al cuidador
    // Se cuentan los avisos sin instancia (caídas) antes y después: no se compara
    // el reloj de la PC con el del contenedor (pueden estar desfasados)
    const avisosDeCaida = async () => (await cuidador.endpoints.notificationLog(juan.id)).filter((e) => e.reminder_instance_id === null);
    const previos = (await avisosDeCaida()).length;
    const detectado_en = new Date(Date.now() - 1000).toISOString();
    const caida = await adulto.endpoints.registrarCaida(detectado_en, { lat: -34.6, lon: -58.38 });
    expect(caida.estado).toBe('notificado');
    expect((await adulto.endpoints.registrarCaida(detectado_en)).id).toBe(caida.id); // reintento idempotente

    let nuevos = [];
    for (let i = 0; i < 40 && nuevos.length <= previos; i += 1) {
      nuevos = await avisosDeCaida();
      if (nuevos.length <= previos) await new Promise((r) => setTimeout(r, 250));
    }
    expect(nuevos.length).toBe(previos + 1); // uno solo: el reintento no avisa dos veces
    expect(nuevos.every((e) => e.nivel_escalamiento === 1)).toBe(true);

    // El cuidador (con gestion_completa desde el test de gestión remota) la marca como atendida
    const [vista] = await cuidador.endpoints.caidas(rosa.id);
    expect(vista).toMatchObject({ id: caida.id, origen: 'boton_ayuda', ubicacion: { lat: -34.6, lon: -58.38 } });
    expect((await cuidador.endpoints.resolverCaida(rosa.id, caida.id)).estado).toBe('resuelto');
    const alertas = await cuidador.endpoints.alertasSalud(rosa.id);
    expect(alertas[0]).toMatchObject({ tipo: 'caida', nivel_riesgo: 'alto', notificado: true });
  }, 30000);

  it('botón de ayuda con el motor real: teléfono del acompañante offline y pedido que llega al servidor', async () => {
    let db;
    const motor = createMotor({
      getDb: async () => { db ??= await crearDbDePrueba(); return db; },
      endpoints: adulto.endpoints,
      alarmas: { reprogramar: async (f) => f.length, cancelar: async () => {}, cancelarTodas: async () => {} },
      getUsuario: async () => rosa,
    });
    await motor.sincronizar();
    // auth devuelve el teléfono del acompañante solo por el vínculo activo
    expect(await motor.acompanantes()).toEqual([{ nombre: 'Juan Contrato', telefono: '+54 11 5555-1111' }]);

    expect(await motor.pedirAyuda({ ubicacion: { lat: -34.61, lon: -58.4 } })).toEqual({ enviada: true });
    expect((await motor.estado()).caidasPendientes).toBe(0);
    const [ultima] = await cuidador.endpoints.caidas(rosa.id);
    expect(ultima).toMatchObject({ estado: 'notificado', origen: 'boton_ayuda', ubicacion: { lat: -34.61, lon: -58.4 } });
  });

  it('carga manual con el motor real: sin red queda en la cola, el reintento usa el mismo id_origen y no duplica', async () => {
    let db;
    let caida = true;
    const enviados = [];
    // Primera subida: la red se corta DESPUÉS de que el servidor guardó la
    // lectura (el peor caso). El reintento manda el mismo id_origen.
    const endpoints = {
      ...adulto.endpoints,
      registrarLecturas: async (lote) => {
        enviados.push(lote[0].id_origen);
        const r = await adulto.endpoints.registrarLecturas(lote);
        if (caida) { caida = false; throw Object.assign(new Error('se cortó la red'), { isNetwork: true }); }
        return r;
      },
    };
    const motor = createMotor({
      getDb: async () => { db ??= await crearDbDePrueba(); return db; },
      endpoints,
      alarmas: { reprogramar: async (f) => f.length, cancelar: async () => {}, cancelarTodas: async () => {} },
      getUsuario: async () => rosa,
      generarId: () => crypto.randomUUID(),
    });
    const sistolica = 100 + Math.floor(Math.random() * 90); // para encontrarla entre las demás
    expect(await motor.cargarPresion({ sistolica: String(sistolica), diastolica: '70', frecuencia_cardiaca: '66' })).toEqual({ encolada: true });
    await motor.sincronizar(); // la del disparo en segundo plano o esta: alguna se corta
    await motor.sincronizar();

    expect(new Set(enviados).size).toBe(1); // siempre el mismo id_origen
    expect(enviados.length).toBeGreaterThanOrEqual(2);
    // "hasta" explícito: la lectura lleva la hora de la PC y, sin él, el servidor
    // usa la suya; si la PC va adelantada, la lectura quedaría fuera del rango
    const { lecturas } = await cuidador.endpoints.lecturasPresion(rosa.id, {
      desde: new Date(Date.now() - 86400000).toISOString(), hasta: new Date(Date.now() + 3600000).toISOString(),
    });
    const estas = lecturas.filter((l) => l.sistolica === sistolica && l.diastolica === 70);
    expect(estas).toEqual([expect.objectContaining({ frecuencia_cardiaca: 66, fuente: 'carga_manual' })]); // una sola
    expect(await db.getAllAsync('SELECT * FROM lecturas_pendientes')).toEqual([]); // borrada del teléfono
  });

  it('pulso del reloj (6R.2b): el DataItem del contrato llega al servidor como solo pulso', async () => {
    const contrato = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '../../../../contratos/datalayer/pulso-v1.json'), 'utf8'));
    // medido_en reciente (el del contrato es fijo): el resto, el formato exacto del reloj
    const medido_en = new Date(Date.now() - 600000).toISOString();
    const reloj = {
      pendientes: [{ uri: `wear://reloj${contrato.ruta}`, datos: { ...contrato.datos, id_origen: crypto.randomUUID(), medido_en } }],
      confirmados: [],
      async pulsosPendientes() { return this.pendientes; },
      async confirmarPulso(uri) { this.confirmados.push(uri); this.pendientes = []; return 1; },
    };
    let db;
    const motor = createMotor({
      getDb: async () => { db ??= await crearDbDePrueba(); return db; },
      endpoints: adulto.endpoints,
      alarmas: { reprogramar: async (f) => f.length, cancelar: async () => {}, cancelarTodas: async () => {} },
      getUsuario: async () => rosa,
      generarId: () => crypto.randomUUID(),
      reloj,
    });
    const res = await motor.sincronizar();
    expect(res).toMatchObject({ pulsosReloj: 1, error: null });
    expect(reloj.confirmados).toHaveLength(1);

    const { lecturas } = await cuidador.endpoints.lecturasPresion(rosa.id);
    const delReloj = lecturas.filter((l) => l.fuente === 'reloj_wear_os');
    expect(delReloj).toEqual([expect.objectContaining({ sistolica: null, diastolica: null, frecuencia_cardiaca: contrato.datos.frecuencia_cardiaca })]);
    expect(await db.getAllAsync('SELECT * FROM lecturas_pendientes')).toEqual([]);
  });

  it('presión automática (6R.5a): la medición de Samsung Health llega con su fuente y su uid no se duplica', async () => {
    // Forma de lo que entrega el módulo nativo (prueba del 2026-11-12), con fecha reciente
    const punto = { uid: crypto.randomUUID().toUpperCase(), sistolica: 113.0, diastolica: 72.0, pulso: 86, medido_en: new Date(Date.now() - 900000).toISOString() };
    const lectura = lecturaDesdeSamsung(punto);
    expect(lectura.fuente).toBe(FUENTE_SAMSUNG);
    expect(await adulto.endpoints.registrarLecturas([lectura])).toEqual({ recibidas: 1, nuevas: 1, repetidas: 0 });
    // La ventana de 7 días se relee: la misma medición vuelve con el mismo uid
    expect((await adulto.endpoints.registrarLecturas([lecturaDesdeSamsung(punto)])).repetidas).toBe(1);

    const { lecturas } = await cuidador.endpoints.lecturasPresion(rosa.id);
    expect(lecturas.filter((l) => l.fuente === FUENTE_SAMSUNG)).toEqual([
      expect.objectContaining({ sistolica: 113, diastolica: 72, frecuencia_cardiaca: 86 })]);
    // Los rangos del cliente son los del servidor: el máximo técnico entra, uno más no se envía
    const max = lecturaDesdeSamsung({ ...punto, uid: crypto.randomUUID(), sistolica: RANGOS_LECTURA.sistolica.max });
    expect((await adulto.endpoints.registrarLecturas([max])).nuevas).toBe(1);
    expect(lecturaDesdeSamsung({ ...punto, sistolica: RANGOS_LECTURA.sistolica.max + 1 })).toBeNull();
    await expect(adulto.endpoints.registrarLecturas([{ ...lectura, id_origen: crypto.randomUUID(), sistolica: RANGOS_LECTURA.sistolica.max + 1 }]))
      .rejects.toMatchObject({ status: 400 });
  });

  it('referencia de brazalete (6R.6b): la calcula health con las lecturas con brazalete, por el gateway', async () => {
    const ref = await adulto.endpoints.referenciaPresion(rosa.id);
    const { lecturas } = await cuidador.endpoints.lecturasPresion(rosa.id, {
      desde: new Date(Date.now() - 29 * 86400000).toISOString(), hasta: new Date(Date.now() + 3600000).toISOString(),
    });
    // Mismo rango que usó health (su propio reloj): una lectura recién cargada con la
    // hora de la PC puede quedar apenas después de su "ahora" si la PC va adelantada
    const enRango = (l) => Date.parse(l.medido_en) >= Date.parse(ref.desde) && Date.parse(l.medido_en) <= Date.parse(ref.hasta);
    const conBrazalete = lecturas.filter((l) => l.fuente === 'carga_manual' && l.sistolica != null && enRango(l));
    expect(ref.lecturas).toBe(conBrazalete.length); // las del reloj (samsung_health_monitor) no cuentan
    if (ref.lecturas >= 3) expect(ref).toMatchObject({ sistolica: expect.any(Number), diastolica: expect.any(Number) });
    else expect(ref).toMatchObject({ sistolica: null, diastolica: null });
    // un acompañante con permiso de lectura también la puede ver (GET); un extraño no
    const extrano = cliente();
    await registrar(extrano, 'cuidador');
    await expect(extrano.endpoints.referenciaPresion(rosa.id)).rejects.toMatchObject({ status: 403 });
  });

  it('control de presión (6R.6a): lo crean la persona o un acompañante con gestión, y no toca la adherencia', async () => {
    const adherenciaAntes = await cuidador.endpoints.adherencia(rosa.id, 7);
    const fecha_inicio = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

    // La persona: todos los días (dias_semana completo); el cuidador (con gestion_completa): cada 2 días
    const propio = await adulto.endpoints.crearControlPresion(rosa.id, controlDesdeFormulario({
      hora: '17:00', frecuencia_tipo: 'dias_semana', dias_semana: [0, 1, 2, 3, 4, 5, 6], fecha_inicio,
    }).datos);
    expect(propio).toMatchObject({ user_id: rosa.id, creado_por: rosa.id, hora: '17:00', cada_n_dias: null });
    const delCuidador = await cuidador.endpoints.crearControlPresion(rosa.id, controlDesdeFormulario({
      hora: '09:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: '2', fecha_inicio,
    }).datos);
    expect(delCuidador).toMatchObject({ creado_por: juan.id, cada_n_dias: 2, dias_semana: null });

    // Un acompañante con permiso de lectura lo ve, pero no lo configura (lo decide el
    // gateway). Es otro acompañante: el permiso se cachea 30 s en el gateway
    const lector = cliente();
    await registrar(lector, 'cuidador');
    const invLector = await lector.endpoints.invite(rosa.email, 'lectura');
    await adulto.endpoints.acceptRelationship(invLector.id, 'lectura');
    expect((await lector.endpoints.controlesPresion(rosa.id)).map((c) => c.id).sort()).toEqual([propio.id, delCuidador.id].sort());
    await expect(lector.endpoints.crearControlPresion(rosa.id, { hora: '10:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: 1, fecha_inicio }))
      .rejects.toMatchObject({ status: 403 });

    // Feed: el control llega como "Tomarte la presión", con el instante calculado por el servidor
    const desde = new Date().toISOString();
    const hasta = new Date(Date.now() + 47 * 3600 * 1000).toISOString();
    const feed = await adulto.endpoints.feed(rosa.id, { from: desde, to: hasta });
    const controles = feed.filter((i) => i.tipo_origen === 'medicion_presion' && i.origen_id === propio.id);
    expect(controles.length).toBeGreaterThanOrEqual(1);
    expect(aFilaLocal(controles[0], rosa.id, desde).titulo).toBe('Tomarte la presión');

    // Cumplido automático (con registro) y un remedio que lo rechaza
    const cumplido = await adulto.endpoints.confirm(rosa.id, controles[0].id, { canal: 'automatico' });
    expect(cumplido).toMatchObject({ estado: 'confirmado', canal_confirmacion: 'automatico' });
    const toma = feed.find((i) => i.tipo_origen === 'medicacion' && i.estado !== 'confirmado');
    await expect(adulto.endpoints.confirm(rosa.id, toma.id, { canal: 'automatico' })).rejects.toMatchObject({ status: 400 });

    // La adherencia a la medicación no cambió
    expect((await cuidador.endpoints.adherencia(rosa.id, 7)).total).toEqual(adherenciaAntes.total);

    // Limpieza: los demás casos del contrato no esperan controles
    await adulto.endpoints.desactivarControlPresion(rosa.id, propio.id);
    await cuidador.endpoints.desactivarControlPresion(rosa.id, delCuidador.id);
    expect(await adulto.endpoints.controlesPresion(rosa.id)).toEqual([]);
  });

  it('control de presión con el motor real (6R.6b): la carga manual lo cumple en el servidor, automatico y con su medido_en', async () => {
    // Un control para dentro de 30 min, en la hora local de la persona (zona de auth por defecto)
    const en30 = new Date(Date.now() + 30 * 60000);
    const partes = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(en30).map((p) => [p.type, p.value]));
    const control = await adulto.endpoints.crearControlPresion(rosa.id, {
      hora: `${partes.hour}:${partes.minute}`, frecuencia_tipo: 'cada_n_dias', cada_n_dias: 1,
      fecha_inicio: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
    });

    let db;
    const motor = createMotor({
      getDb: async () => { db ??= await crearDbDePrueba(); return db; },
      endpoints: adulto.endpoints,
      alarmas: { reprogramar: async (f) => f.length, cancelar: async () => {}, cancelarTodas: async () => {} },
      getUsuario: async () => rosa,
      generarId: () => crypto.randomUUID(),
    });
    await motor.sincronizar(); // baja el feed con el control
    expect(await motor.cargarPresion({ sistolica: '131', diastolica: '83', frecuencia_cardiaca: '' })).toEqual({ encolada: true });
    await motor.sincronizar();
    await motor.sincronizar();

    const feed = await adulto.endpoints.feed(rosa.id, {
      from: new Date(Date.now() - 3600000).toISOString(), to: new Date(Date.now() + 3 * 3600000).toISOString(),
    });
    const inst = feed.find((i) => i.origen_id === control.id);
    expect(inst).toMatchObject({ tipo_origen: 'medicion_presion', estado: 'confirmado', canal_confirmacion: 'automatico' });
    // confirmado_en = medido_en de la lectura (B2), no la hora en que se subió
    const { lecturas } = await cuidador.endpoints.lecturasPresion(rosa.id, {
      desde: new Date(Date.now() - 3600000).toISOString(), hasta: new Date(Date.now() + 3600000).toISOString(),
    });
    const lectura = lecturas.find((l) => l.sistolica === 131 && l.diastolica === 83);
    expect(new Date(inst.confirmado_en).getTime()).toBe(new Date(lectura.medido_en).getTime());
    await adulto.endpoints.desactivarControlPresion(rosa.id, control.id);
  });

  it('token de caídas (6R.4a): solo sirve para avisar una caída, que llega como automática y avisa al cuidador', async () => {
    const contrato = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '../../../../contratos/datalayer/caida-v1.json'), 'utf8'));
    const { token, vence_en } = await adulto.endpoints.tokenCaidas();
    const dias = (Date.parse(vence_en) - Date.now()) / 86400000;
    expect(dias).toBeGreaterThan(6.9);
    // vence_en sale del reloj del contenedor y Date.now() del de la PC: se tolera
    // un minuto de desfase entre los dos (no se comparan relojes distintos al ms)
    expect(dias).toBeLessThanOrEqual(7 + 1 / 1440);
    const conToken = (metodo, ruta, cuerpo) => fetchReal(`${BASE}${ruta}`, {
      method: metodo,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });

    // La compuerta: nada más que POST /salud/caidas, incluidas las lecturas
    expect((await conToken('GET', `/salud/users/${rosa.id}/lecturas`)).status).toBe(403);
    expect((await conToken('POST', '/salud/lecturas', { lecturas: [] })).status).toBe(403);
    expect((await conToken('GET', '/users/me')).status).toBe(403);
    expect((await conToken('POST', '/auth/token-caidas', {})).status).toBe(403);
    expect((await conToken('GET', `/reminders/users/${rosa.id}/feed`)).status).toBe(403);

    // El DataItem del contrato, con el detectado_en TAL CUAL (reciente, para que
    // el servidor lo acepte), como lo mandaría el trabajo nativo de la 6R.4b
    const avisosDeCaida = async () => (await cuidador.endpoints.notificationLog(juan.id)).filter((e) => e.reminder_instance_id === null);
    const previos = (await avisosDeCaida()).length;
    const detectado_en = new Date(Date.now() - 5000).toISOString();
    const caida = { ...contrato.caida, detectado_en };
    const r = await conToken('POST', '/salud/caidas', { detectado_en: caida.detectado_en, origen: caida.origen });
    expect(r.status).toBe(201);
    const registrada = await r.json();

    // El respaldo de JS (token normal) con el MISMO detectado_en no duplica
    const respaldo = await adulto.endpoints.registrarCaida(detectado_en, undefined, { origen: 'automatico' });
    expect(respaldo.id).toBe(registrada.id);

    let nuevos = [];
    for (let i = 0; i < 40 && nuevos.length <= previos; i += 1) {
      nuevos = await avisosDeCaida();
      if (nuevos.length <= previos) await new Promise((res) => setTimeout(res, 250));
    }
    expect(nuevos.length).toBe(previos + 1); // un solo aviso al cuidador, por los dos caminos
    const vistas = await cuidador.endpoints.caidas(rosa.id);
    expect(vistas.find((c) => c.id === registrada.id)).toMatchObject({ origen: 'automatico' });
  });

  it('caída del reloj (6R.4b), respaldo de JS con el motor real: llega como automática con el detectado_en del reloj', async () => {
    const contrato = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '../../../../contratos/datalayer/caida-v1.json'), 'utf8'));
    // El reloj la midió hace 2 minutos (con milisegundos propios); el teléfono la procesa ahora
    const detectado_en = new Date(Date.now() - 120000 - 437).toISOString();
    const reloj = {
      caidas: [{ uri: `wear://reloj${contrato.ruta}`, datos: { ...contrato.datos, id_origen: crypto.randomUUID(), detectado_en } }],
      confirmadas: [],
      credencial: null,
      async pulsosPendientes() { return []; },
      async confirmarPulso() { return 1; },
      async caidasPendientes() { return this.caidas; },
      async confirmarCaida(uri) { this.confirmadas.push(uri); this.caidas = []; return 1; },
      async credencialVenceEn() { return this.credencial?.venceEn ?? null; },
      async guardarCredencial(token, venceEn, apiUrl) { this.credencial = { token, venceEn, apiUrl }; },
      async guardarAcompanantes() {},
      async borrarCredencial() { this.credencial = null; },
    };
    let db;
    const motor = createMotor({
      getDb: async () => { db ??= await crearDbDePrueba(); return db; },
      endpoints: adulto.endpoints,
      alarmas: { reprogramar: async (f) => f.length, cancelar: async () => {}, cancelarTodas: async () => {} },
      getUsuario: async () => rosa,
      generarId: () => crypto.randomUUID(),
      reloj,
      apiUrl: BASE,
    });
    const res = await motor.sincronizar();
    expect(res).toMatchObject({ caidasReloj: 1, error: null });
    expect(reloj.confirmadas).toHaveLength(1);
    // La sincronización también dejó un token de caídas real, que el envío nativo usaría
    expect(reloj.credencial).toMatchObject({ apiUrl: BASE });
    expect(Date.parse(reloj.credencial.venceEn) - Date.now()).toBeGreaterThan(6.9 * 86400000);

    const vistas = await cuidador.endpoints.caidas(rosa.id);
    const esta = vistas.find((c) => Date.parse(c.detectado_en) === Date.parse(detectado_en));
    expect(esta).toMatchObject({ origen: 'automatico' }); // con el instante del reloj, no el de llegada

    // Al cerrar sesión, el token se borra del almacenamiento seguro
    await motor.borrarTodo();
    expect(reloj.credencial).toBeNull();
  });

  it('carga manual: los rangos de @rv/client son los mismos que valida el servidor', async () => {
    const medidoEn = new Date(Date.now() - 3600 * 1000).toISOString();
    const enviar = (form) => adulto.endpoints.registrarLecturas([
      lecturaManualDesdeFormulario(form, { idOrigen: crypto.randomUUID(), medidoEn }),
    ]);
    const { sistolica: s, diastolica: d, frecuencia_cardiaca: f } = RANGOS_LECTURA;
    // Los extremos que la app acepta, el servidor también
    const extremos = [
      { sistolica: String(s.max), diastolica: String(d.min), frecuencia_cardiaca: String(f.min) },
      { sistolica: String(s.min + 1), diastolica: String(s.min), frecuencia_cardiaca: String(f.max) },
      { sistolica: String(d.max + 1), diastolica: String(d.max) },
    ];
    for (const form of extremos) {
      expect(validarLecturaManual(form)).toEqual({});
      await expect(enviar(form)).resolves.toMatchObject({ nuevas: 1 });
    }
    // Lo que la app rechaza, el servidor también (un paso afuera de cada límite)
    const afuera = [
      { sistolica: String(s.min - 1), diastolica: String(d.min) },
      { sistolica: String(s.max + 1), diastolica: '80' },
      { sistolica: '250', diastolica: String(d.max + 1) },
      { sistolica: '120', diastolica: String(d.min - 1) },
      { sistolica: '120', diastolica: '80', frecuencia_cardiaca: String(f.max + 1) },
      { sistolica: '120', diastolica: '80', frecuencia_cardiaca: String(f.min - 1) },
      { sistolica: '90', diastolica: '90' }, // la máxima no es mayor que la mínima
    ];
    for (const form of afuera) {
      expect(Object.keys(validarLecturaManual(form)).length).toBeGreaterThan(0);
      await expect(enviar(form)).rejects.toMatchObject({ status: 400 });
    }
  });

  it('asistente por el gateway: el filtro deriva consultas médicas y emergencias sin llamar al modelo', async () => {
    const pedir = (texto) => adulto.endpoints.asistente({ nombre: 'Rosa', tomas_hoy: [], mensajes: [{ rol: 'persona', texto }] });
    const medica = await pedir('¿Cuántas pastillas de Enalapril tomo?');
    expect(medica).toEqual({ respuesta: expect.stringMatching(/tu médico/), origen: 'derivacion' });
    const urgencia = await pedir('Me caí en la cocina');
    expect(urgencia).toEqual({ respuesta: expect.stringMatching(/Necesito ayuda/), origen: 'derivacion' });
    // Sin ANTHROPIC_API_KEY en el entorno de desarrollo: "no disponible" (con clave, origen 'modelo')
    const charla = await pedir('Hola, ¿cómo estás?');
    expect(['sin_servicio', 'modelo']).toContain(charla.origen);
    // Solo la persona: un cuidador no puede usarlo
    await expect(cuidador.endpoints.asistente({ mensajes: [{ rol: 'persona', texto: 'Hola' }] })).rejects.toMatchObject({ status: 403 });
  });

  it('asistente (2026-11-28): una cita de hoy llega al contexto, y el gateway acepta el contexto ampliado', async () => {
    const r = rangosAsistente();
    const en = new Date(Date.parse(r.hoyHasta) - 5 * 60 * 1000); // hoy, 23:55 local
    await adulto.endpoints.createAppointment(rosa.id, { categoria: 'consulta', titulo: 'Turno de contrato', fecha_hora: en.toISOString() });
    const citas = citasProximas(await adulto.endpoints.appointments(rosa.id, { from: r.citasDesde, to: r.citasHasta }));
    expect(citas).toContainEqual({ titulo: 'Turno de contrato', fecha: r.hoy, hora: '23:55' });

    // consulta médica: el filtro responde sin llamar al modelo, pero el cuerpo pasa la validación real
    const resp = await adulto.endpoints.asistente({
      nombre: 'Rosa', hoy: r.hoy, tomas_hoy: [], tomas_manana: [], citas, mensajes: [{ rol: 'persona', texto: '¿Cuál es la dosis?' }],
    });
    expect(resp.origen).toBe('derivacion');
  });

  it('perfil de accesibilidad: auth acepta los 3 niveles de @rv/client y rechaza valores fuera del vocabulario', async () => {
    for (const nivel of NIVELES_ORDEN) {
      const guardado = await adulto.endpoints.guardarPerfilAccesibilidad(perfilDeNivel(nivel, { ajusteManual: true }));
      expect(guardado).toMatchObject({ ...perfilDeNivel(nivel, { ajusteManual: true }), escala_fuente: expect.anything() });
      expect(Number(guardado.escala_fuente)).toBe(perfilDeNivel(nivel).escala_fuente);
      expect(nivelDePerfil(await adulto.endpoints.perfilAccesibilidad())).toBe(nivel);
    }
    await expect(adulto.endpoints.guardarPerfilAccesibilidad({ ...perfilDeNivel('asistido'), densidad: 'compacta' }))
      .rejects.toMatchObject({ status: 400 });
    await adulto.endpoints.guardarPerfilAccesibilidad(perfilDeNivel('estandar')); // se deja como estaba
  });

  it('nivel de accesibilidad con el motor real: elegido en el teléfono, llega a auth y vuelve', async () => {
    let db;
    const nuevoMotor = () => createMotor({
      getDb: async () => { db ??= await crearDbDePrueba(); return db; },
      endpoints: adulto.endpoints,
      alarmas: { reprogramar: async (f) => f.length, cancelar: async () => {}, cancelarTodas: async () => {} },
      getUsuario: async () => rosa,
    });
    const motor = nuevoMotor();
    await motor.elegirNivel('asistido');
    await motor.sincronizar();
    expect(nivelDePerfil(await adulto.endpoints.perfilAccesibilidad())).toBe('asistido');
    expect((await motor.perfilAccesibilidad()).pendiente).toBe(false);

    // Otro teléfono de la misma persona (base vacía) lo recibe del servidor
    db = undefined;
    const otro = nuevoMotor();
    await otro.sincronizar();
    expect(await otro.perfilAccesibilidad()).toMatchObject({ nivel: 'asistido', ajuste_manual: true });
    await adulto.endpoints.guardarPerfilAccesibilidad(perfilDeNivel('estandar')); // se deja como estaba
  });

  it('nivel desde el panel (8.3): llega al teléfono como ajuste manual y la persona lo puede revertir', async () => {
    let db;
    const motor = createMotor({
      getDb: async () => { db ??= await crearDbDePrueba(); return db; },
      endpoints: adulto.endpoints,
      alarmas: { reprogramar: async (f) => f.length, cancelar: async () => {}, cancelarTodas: async () => {} },
      getUsuario: async () => rosa,
    });
    await motor.sincronizar(); // el teléfono conoce la versión actual (estándar)

    // sin vínculo no se ve; con lectura se ve pero no se cambia
    const extraño = cliente();
    await registrar(extraño, 'cuidador');
    await expect(extraño.endpoints.perfilAccesibilidadDe(rosa.id)).rejects.toMatchObject({ status: 403 });
    await adulto.endpoints.changePermission(relId, 'lectura');
    expect(nivelDePerfil(await cuidador.endpoints.perfilAccesibilidadDe(rosa.id))).toBe('estandar');
    await expect(cuidador.endpoints.guardarPerfilAccesibilidadDe(rosa.id, perfilDeNivel('maximo')))
      .rejects.toMatchObject({ status: 403 });
    await adulto.endpoints.changePermission(relId, 'gestion_completa');

    // con gestion_completa: aunque pida ajuste_manual false, auth guarda true
    const cambiado = await cuidador.endpoints.guardarPerfilAccesibilidadDe(rosa.id, perfilDeNivel('maximo'));
    expect(cambiado).toMatchObject({ nivel_soporte: 'maximo', ajuste_manual: true });

    // llega al teléfono en la próxima sincronización, con el aviso para volver atrás
    await motor.sincronizar();
    expect(await motor.perfilAccesibilidad()).toMatchObject({
      nivel: 'maximo', ajuste_manual: true, cambio_remoto: { anterior: 'estandar' },
    });

    // la persona vuelve al anterior desde su teléfono y el panel lo ve
    await motor.elegirNivel('estandar', { ajusteManual: true });
    await motor.sincronizar();
    expect(nivelDePerfil(await cuidador.endpoints.perfilAccesibilidadDe(rosa.id))).toBe('estandar');
    expect(await motor.perfilAccesibilidad()).toMatchObject({ nivel: 'estandar', pendiente: false, cambio_remoto: null });
    await adulto.endpoints.guardarPerfilAccesibilidad(perfilDeNivel('estandar')); // se deja como estaba
  });

  it('una sesión vencida se renueva sola con el refresh token', async () => {
    // simula access token vencido: se descarta el que está en memoria
    await adulto.session.saveTokens({ accessToken: 'vencido' });
    const me = await adulto.endpoints.me();
    expect(me.id).toBe(rosa.id);
  });
});
