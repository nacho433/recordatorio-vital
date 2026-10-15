// Reporte de adherencia de una persona: cuántas tomas se confirmaron en los
// últimos 7 y 30 días y el detalle diario. Es un recuento de hechos, no una
// evaluación clínica (regla 7.1).
//
// Visualización: dos indicadores grandes (el dato principal), barras apiladas
// por día (tomadas / sin confirmar) con leyenda, tooltip y una tabla como
// alternativa accesible. Colores: slots 1 y 2 de la paleta categórica de
// referencia, validados (CVD ΔE 24.7, contraste ≥ 3:1 sobre blanco).
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '@rv/client/react';
import { useEndpoints } from '../servicios-contexto';
import { useDatos } from '../useDatos';
import { buscarVinculo } from '../usarVinculo';
import { Mensaje, Opciones } from '../ui/componentes';

const SERIES = [
  { clave: 'confirmadas', nombre: 'Tomadas', color: 'var(--serie-1)' },
  { clave: 'omitidas', nombre: 'Sin confirmar', color: 'var(--serie-2)' },
];

const fechaCorta = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function Indicador({ titulo, total }) {
  const resueltas = total.confirmadas + total.omitidas;
  return (
    <div className="indicador">
      <p className="indicador-titulo">{titulo}</p>
      {total.porcentaje === null ? (
        <p className="indicador-valor suave">Sin tomas para medir</p>
      ) : (
        <>
          <p className="indicador-valor">{total.porcentaje}%</p>
          <p className="suave">{total.confirmadas} de {resueltas} tomas confirmadas</p>
        </>
      )}
      {total.confirmadas > 0 ? (
        <p className="suave">Confirmadas por voz: {total.confirmadas_por_voz ?? 0} de {total.confirmadas}</p>
      ) : null}
    </div>
  );
}

function TooltipDia({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="tooltip">
      <strong>{fechaCorta(label)}</strong>
      {SERIES.map((s) => (
        <div key={s.clave} className="tooltip-fila">
          <span className="muestra" style={{ background: s.color }} aria-hidden="true" />
          {s.nombre}: <strong>{d[s.clave]}</strong>
        </div>
      ))}
      {d.pendientes ? <div className="suave">Pendientes: {d.pendientes}</div> : null}
    </div>
  );
}

function GraficoDiario({ dias }) {
  return (
    <figure className="grafico" aria-label="Tomas por día">
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={dias} margin={{ top: 8, right: 8, bottom: 0, left: -16 }} barCategoryGap="30%">
          <CartesianGrid vertical={false} stroke="var(--grilla)" />
          <XAxis dataKey="fecha" tickFormatter={fechaCorta} tick={{ fill: 'var(--texto-suave)', fontSize: 13 }} axisLine={{ stroke: 'var(--borde)' }} tickLine={false} minTickGap={8} />
          <YAxis allowDecimals={false} tick={{ fill: 'var(--texto-suave)', fontSize: 13 }} axisLine={false} tickLine={false} />
          <Tooltip content={<TooltipDia />} cursor={{ fill: 'var(--cursor-grafico)' }} />
          <Legend formatter={(v) => <span style={{ color: 'var(--texto)' }}>{v}</span>} />
          {SERIES.map((s, i) => (
            <Bar
              key={s.clave}
              dataKey={s.clave}
              name={s.nombre}
              stackId="tomas"
              fill={s.color}
              stroke="var(--superficie)"
              strokeWidth={2}
              radius={i === SERIES.length - 1 ? [4, 4, 0, 0] : 0}
              maxBarSize={28}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </figure>
  );
}

function TablaDiaria({ dias }) {
  return (
    <details className="tabla-datos">
      <summary>Ver los datos como tabla</summary>
      <table className="tabla">
        <caption className="solo-lector">Tomas por día</caption>
        <thead>
          <tr><th scope="col">Día</th><th scope="col">Tomadas</th><th scope="col">Sin confirmar</th><th scope="col">Pendientes</th><th scope="col">Confirmadas</th></tr>
        </thead>
        <tbody>
          {dias.map((d) => (
            <tr key={d.fecha}>
              <td>{fechaCorta(d.fecha)}</td>
              <td>{d.confirmadas}</td>
              <td>{d.omitidas}</td>
              <td>{d.pendientes}</td>
              <td>{d.porcentaje === null ? '—' : `${d.porcentaje}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

export function Reporte() {
  const { id: adultoId } = useParams();
  const { user } = useAuth();
  const endpoints = useEndpoints();
  const [rango, setRango] = useState('7');
  const { datos, error, cargando } = useDatos(async () => {
    const rel = await buscarVinculo(endpoints, user.id, adultoId);
    if (!rel) return { rel };
    const [semana, mes] = await Promise.all([endpoints.adherencia(adultoId, 7), endpoints.adherencia(adultoId, 30)]);
    return { rel, semana, mes };
  }, [endpoints, user.id, adultoId]);

  if (cargando && !datos) return <p role="status">Cargando…</p>;
  if (error) return <Mensaje>{error}</Mensaje>;
  if (!datos?.rel) return <Mensaje>No tenés acceso a esta persona.</Mensaje>;

  const { rel, semana, mes } = datos;
  const serie = rango === '7' ? semana : mes;
  return (
    <>
      <p><Link to={`/personas/${adultoId}`}>← {rel.adulto_mayor_nombre}</Link></p>
      <h1>Reporte de {rel.adulto_mayor_nombre}</h1>
      <p className="suave">
        Cuenta las tomas cuya hora ya pasó: tomadas y sin confirmar. Las pendientes de hoy no cuentan
        porque todavía pueden confirmarse. No es una evaluación médica: ante cualquier duda, consultá con su médico.
      </p>

      <div className="indicadores">
        <Indicador titulo="Últimos 7 días" total={semana.total} />
        <Indicador titulo="Últimos 30 días" total={mes.total} />
      </div>

      <section aria-labelledby="titulo-diario" className="tarjeta">
        <h2 id="titulo-diario">Tomas por día</h2>
        <Opciones
          etiqueta="Período"
          nombre="rango"
          valor={rango}
          onChange={setRango}
          opciones={[{ valor: '7', etiqueta: '7 días' }, { valor: '30', etiqueta: '30 días' }]}
        />
        <GraficoDiario dias={serie.dias} />
        <TablaDiaria dias={serie.dias} />
      </section>
    </>
  );
}
