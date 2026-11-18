// Salud de una persona (Fase 6.4, ajustada en la 6R.1): presión de los últimos 30 días,
// caídas (pedidos de ayuda) y alertas de salud.
//
// Regla 7.1: la presión se muestra como DATO, con la leyenda fija de que cada
// medición tiene su origen y no reemplaza la consulta (6R.5: carga manual o
// reloj con Samsung Health Monitor). Sin umbrales, sin líneas de referencia y sin
// colores de "riesgo": el panel no interpreta los valores.
//
// Visualización: dos líneas (sistólica y diastólica) en un solo eje en mmHg,
// con eje X de tiempo real (las mediciones llegan a horas irregulares).
// Leyenda + etiqueta directa al final de cada línea, tooltip con cursor y
// tabla como alternativa accesible. Colores: slots 1 y 2 de la paleta
// categórica de referencia, validados con el script (CVD ΔE 24,7, contraste
// ≥ 3:1 sobre blanco), los mismos del reporte de tomas.
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { CartesianGrid, Legend, Line, LineChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AVISO_RELOJ_PANEL, FUENTE_SAMSUNG, mensajeDeError } from '@rv/client';
import { DIAS_HISTORIAL, SeccionControles } from './ControlesPresion';
import { useAuth } from '@rv/client/react';
import { useEndpoints } from '../servicios-contexto';
import { useDatos } from '../useDatos';
import { buscarVinculo, puedeGestionar } from '../usarVinculo';
import { enlaceMapa, fechaHora } from '../formato';
import { SeccionUbicacion, useCompletarUbicacionDeCaidas } from '../ubicacion/Ubicacion';
import { Boton, Mensaje } from '../ui/componentes';
import { useEventosDe } from '../tiempoReal/TiempoReal';
import { textoDeEvento } from '../tiempoReal/textosDeEventos';
import { Anuncios } from '../tiempoReal/Anuncios';

export const LEYENDA =
  'Mediciones registradas con su origen (tensiómetro cargado a mano o reloj con Samsung Health Monitor); no reemplazan la consulta médica.';

// Procedencia de cada lectura (columna fuente, regla 7.5), en lenguaje simple
export const ORIGEN = {
  carga_manual: 'Carga manual',
  samsung_health_monitor: 'Reloj (Samsung Health Monitor)',
  ble_estandar: 'Tensiómetro Bluetooth',
  reloj_wear_os: 'Reloj',
  health_connect_samsung: 'Reloj (anterior)',
};
const DIAS = 30;

const SERIES = [
  { clave: 'sistolica', nombre: 'Sistólica', color: 'var(--serie-1)' },
  { clave: 'diastolica', nombre: 'Diastólica', color: 'var(--serie-2)' },
];

export const ESTADOS_CAIDA = {
  detectado: { texto: 'Detectada, avisando…', clase: 'estado-pendiente' },
  notificado: { texto: 'Avisada a los acompañantes', clase: 'estado-omitido' },
  resuelto: { texto: 'Atendida', clase: 'estado-ok' },
};
const TIPOS_ALERTA = { caida: 'Pedido de ayuda', tendencia_pa: 'Tendencia de presión' };
// nivel_riesgo prioriza el aviso; no es un diagnóstico
const PRIORIDADES = { alto: 'alta', medio: 'media', bajo: 'baja' };

// enlaceMapa vive en formato.js (lo usa también la ubicación del teléfono, 6U.5)
export { enlaceMapa } from '../formato';

const fmtDia = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit' });
const diaCorto = (t) => fmtDia.format(new Date(t));

function TooltipLectura({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="tooltip">
      <strong>{fechaHora(d.medido_en)}</strong>
      {SERIES.map((s) => (
        <div key={s.clave} className="tooltip-fila">
          <span className="muestra" style={{ background: s.color }} aria-hidden="true" />
          {s.nombre}: <strong>{d[s.clave]} mmHg</strong>
        </div>
      ))}
      {d.fuente === FUENTE_SAMSUNG ? <div className="suave">{AVISO_RELOJ_PANEL}</div> : null}
    </div>
  );
}

// Etiqueta directa solo en el último punto de cada línea, en color de texto
// (el color de la serie lo lleva la marca, no el texto)
const etiquetaFinal = (nombre, ultimo) => function Etiqueta({ x, y, index }) {
  if (index !== ultimo) return null;
  return <text x={x + 10} y={y + 4} fill="var(--texto-suave)" fontSize={13}>{nombre}</text>;
};

// Dominio del eje Y redondeado a decenas, con aire arriba y abajo (marcas legibles: 70, 80, 90…)
function dominioY(datos) {
  const valores = datos.flatMap((d) => [d.sistolica, d.diastolica]);
  return [Math.floor((Math.min(...valores) - 5) / 10) * 10, Math.ceil((Math.max(...valores) + 5) / 10) * 10];
}

// Fase 7.5: las ventanas de tendencia (health_alerts tipo tendencia_pa) se
// sombrean en gris neutro, sin colores de riesgo: marcan dónde se notó el
// cambio, no si es bueno o malo (regla 7.1).
export function GraficoPresion({ lecturas, desde, hasta, ventanas = [] }) {
  const datos = lecturas.map((l) => ({ ...l, t: Date.parse(l.medido_en) }));
  const ultimo = datos.length - 1;
  return (
    <figure className="grafico" aria-label="Presión arterial, últimos 30 días">
      <p className="suave unidad-grafico">Valores en mmHg</p>
      <ResponsiveContainer width="100%" height={280}>
        <LineChart data={datos} margin={{ top: 12, right: 84, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--grilla)" />
          {ventanas.map((v) => (
            <ReferenceArea
              key={v.id}
              x1={Math.max(Date.parse(v.ventana_inicio), Date.parse(desde))}
              x2={Math.min(Date.parse(v.ventana_fin), Date.parse(hasta))}
              fill="var(--sombra-ventana)"
              fillOpacity={1}
              ifOverflow="hidden"
              label={{ value: 'Cambio detectado', position: 'insideBottom', fill: 'var(--texto-suave)', fontSize: 12 }}
            />
          ))}
          <XAxis
            dataKey="t" type="number" scale="time" domain={[Date.parse(desde), Date.parse(hasta)]}
            tickFormatter={diaCorto} tick={{ fill: 'var(--texto-suave)', fontSize: 13 }}
            axisLine={{ stroke: 'var(--borde)' }} tickLine={false} minTickGap={24}
          />
          <YAxis
            allowDecimals={false} domain={dominioY(datos)} width={48}
            tick={{ fill: 'var(--texto-suave)', fontSize: 13 }} axisLine={false} tickLine={false}
          />
          <Tooltip content={<TooltipLectura />} cursor={{ stroke: 'var(--borde)', strokeWidth: 1 }} />
          {/* itemSorter null: la leyenda sigue el orden de las series (sistólica arriba), no el alfabético */}
          <Legend itemSorter={null} formatter={(v) => <span style={{ color: 'var(--texto)' }}>{v}</span>} />
          {SERIES.map((s) => (
            <Line
              key={s.clave}
              dataKey={s.clave}
              name={s.nombre}
              stroke={s.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              dot={{ r: 4, fill: s.color, stroke: 'var(--superficie)', strokeWidth: 2 }}
              activeDot={{ r: 6, fill: s.color, stroke: 'var(--superficie)', strokeWidth: 2 }}
              label={etiquetaFinal(s.nombre, ultimo)}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </figure>
  );
}

function TablaPresion({ lecturas }) {
  return (
    <details className="tabla-datos">
      <summary>Ver los datos como tabla</summary>
      <table className="tabla">
        <caption className="solo-lector">Lecturas de presión</caption>
        <thead>
          <tr><th scope="col">Fecha y hora</th><th scope="col">Sistólica (mmHg)</th><th scope="col">Diastólica (mmHg)</th><th scope="col">Origen</th></tr>
        </thead>
        <tbody>
          {lecturas.map((l) => (
            <tr key={l.id}>
              <td>{fechaHora(l.medido_en)}</td><td>{l.sistolica}</td><td>{l.diastolica}</td>
              <td>
                {ORIGEN[l.fuente] ?? l.fuente}
                {/* Aviso permanente (C2): el reloj mide sin brazalete */}
                {l.fuente === FUENTE_SAMSUNG ? <div className="suave">{AVISO_RELOJ_PANEL}</div> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

async function cargarSalud(endpoints, cuidadorId, adultoId) {
  const rel = await buscarVinculo(endpoints, cuidadorId, adultoId);
  if (!rel) return { rel };
  const hasta = new Date();
  const desde = new Date(hasta.getTime() - DIAS * 24 * 3600 * 1000);
  // Controles de presión (6R.6b): la configuración y si se midió, desde el feed de
  // reminders (el panel no cruza esquemas: lo pide por el gateway)
  const desdeHistorial = new Date(hasta.getTime() - DIAS_HISTORIAL * 24 * 3600 * 1000);
  const [presion, caidas, alertas, controles, feed] = await Promise.all([
    endpoints.lecturasPresion(adultoId, { desde: desde.toISOString(), hasta: hasta.toISOString() }),
    endpoints.caidas(adultoId),
    endpoints.alertasSalud(adultoId),
    endpoints.controlesPresion(adultoId),
    endpoints.feed(adultoId, { from: desdeHistorial.toISOString(), to: hasta.toISOString() }),
  ]);
  // Más reciente primero
  const historial = feed.filter((i) => i.tipo_origen === 'medicion_presion').reverse();
  return { rel, presion, caidas, alertas, controles, historial };
}

export function Salud() {
  const { id: adultoId } = useParams();
  const { user } = useAuth();
  const endpoints = useEndpoints();
  const { datos, error, cargando, recargar } = useDatos(() => cargarSalud(endpoints, user.id, adultoId), [endpoints, user.id, adultoId]);
  const [errorAccion, setErrorAccion] = useState(null);
  const [anuncio, setAnuncio] = useState(null);
  const [urgente, setUrgente] = useState(null);

  // En vivo: un pedido de ayuda nuevo aparece sin recargar la página
  useEventosDe(datos?.rel ? [adultoId] : [], (evento) => {
    const t = textoDeEvento(evento, datos?.rel?.adulto_mayor_nombre);
    if (t) (t.urgente ? setUrgente : setAnuncio)(t.texto);
    if (evento.tipo?.startsWith('health.')) recargar();
  });

  // 6U.5: una caída reciente sin ubicación se completa cuando responde el teléfono
  useCompletarUbicacionDeCaidas(datos?.caidas, recargar);

  async function darDeBaja(control) {
    if (!window.confirm('¿Dar de baja este control de presión? El historial se conserva.')) return;
    setErrorAccion(null);
    try {
      await endpoints.desactivarControlPresion(adultoId, control.id);
      await recargar();
    } catch (err) {
      setErrorAccion(mensajeDeError(err));
    }
  }

  async function atender(caida) {
    if (!window.confirm(`¿Marcar como atendido el pedido de ayuda del ${fechaHora(caida.detectado_en)}?`)) return;
    setErrorAccion(null);
    try {
      await endpoints.resolverCaida(adultoId, caida.id);
      await recargar();
    } catch (err) {
      setErrorAccion(mensajeDeError(err));
    }
  }

  if (cargando && !datos) return <p role="status">Cargando…</p>;
  if (error) return <Mensaje>{error}</Mensaje>;
  if (!datos?.rel) return <Mensaje>No tenés acceso a esta persona.</Mensaje>;

  const { rel, presion, caidas, alertas, controles, historial } = datos;
  // Solo las lecturas con presión: las de solo pulso del reloj (6R.2b) llegan
  // con la presión en null y el panel todavía no muestra el pulso
  const lecturasPresion = presion.lecturas.filter((l) => l.sistolica != null && l.diastolica != null);
  const gestiona = puedeGestionar(rel);
  return (
    <>
      <p><Link to={`/personas/${adultoId}`}>← {rel.adulto_mayor_nombre}</Link></p>
      <h1>Salud de {rel.adulto_mayor_nombre}</h1>
      <Anuncios normal={anuncio} urgente={urgente} onCerrarUrgente={() => setUrgente(null)} />
      <Mensaje>{errorAccion}</Mensaje>

      <section aria-labelledby="titulo-presion" className="tarjeta">
        <h2 id="titulo-presion">Presión arterial (últimos 30 días)</h2>
        <p className="leyenda-fija"><strong>{LEYENDA}</strong></p>
        {lecturasPresion.length === 0 ? (
          <p>Todavía no hay mediciones de presión cargadas.</p>
        ) : (
          <>
            <GraficoPresion
              lecturas={lecturasPresion}
              desde={presion.desde}
              hasta={presion.hasta}
              ventanas={alertas.filter((a) => a.tipo === 'tendencia_pa' && a.ventana_inicio && a.ventana_fin)}
            />
            {alertas.some((a) => a.tipo === 'tendencia_pa') ? (
              <p className="suave">La zona sombreada marca los días en que se notó un cambio sostenido respecto de sus propias mediciones. Conviene comentarlo con su médico.</p>
            ) : null}
            {lecturasPresion.some((l) => l.fuente === FUENTE_SAMSUNG) ? (
              <p className="suave">Lecturas del reloj: {AVISO_RELOJ_PANEL}</p>
            ) : null}
            <TablaPresion lecturas={lecturasPresion} />
          </>
        )}
      </section>

      <SeccionControles controles={controles} historial={historial} rel={rel} yoId={user.id} onBaja={darDeBaja} />

      {/* Fase 6U.5: ubicación del teléfono, junto a los pedidos de ayuda */}
      <SeccionUbicacion rel={rel} yoId={user.id} gestiona={gestiona} onCambio={recargar} />

      <section aria-labelledby="titulo-caidas" className="tarjeta">
        <h2 id="titulo-caidas">Pedidos de ayuda (últimos 90 días)</h2>
        {caidas.length === 0 ? <p>No hubo pedidos de ayuda.</p> : (
          <table className="tabla">
            <caption className="solo-lector">Pedidos de ayuda</caption>
            <thead><tr><th scope="col">Cuándo</th><th scope="col">Estado</th><th scope="col">Dónde</th><th scope="col"><span className="solo-lector">Acciones</span></th></tr></thead>
            <tbody>
              {caidas.map((c) => {
                const e = ESTADOS_CAIDA[c.estado];
                return (
                  <tr key={c.id}>
                    <td>{fechaHora(c.detectado_en)}</td>
                    <td><span className={`etiqueta ${e.clase}`}>{e.texto}</span></td>
                    <td>
                      {c.ubicacion ? (
                        <a href={enlaceMapa(c.ubicacion)} target="_blank" rel="noopener noreferrer">
                          Ver en el mapa<span className="solo-lector"> (se abre en una pestaña nueva, en OpenStreetMap)</span>
                        </a>
                      ) : <span className="suave">Sin ubicación</span>}
                    </td>
                    <td>
                      {gestiona && c.estado !== 'resuelto' ? (
                        <Boton variante="secundario" onClick={() => atender(c)}>Marcar como atendida</Boton>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section aria-labelledby="titulo-alertas" className="tarjeta">
        <h2 id="titulo-alertas">Alertas de salud</h2>
        {alertas.length === 0 ? <p>No hay alertas de salud.</p> : (
          <ul className="lista">
            {alertas.map((a) => (
              <li key={a.id}>
                <strong>{TIPOS_ALERTA[a.tipo] ?? a.tipo}</strong> · {fechaHora(a.generado_en)} · prioridad del aviso: {PRIORIDADES[a.nivel_riesgo]} ·{' '}
                {a.notificado ? 'avisada a los acompañantes' : 'sin avisar todavía'}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
