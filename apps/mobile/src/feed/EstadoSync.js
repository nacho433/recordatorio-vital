// Aviso de sincronización: cuándo fue la última y si hay confirmaciones o
// mediciones de salud (presión cargada a mano o pulso del reloj) esperando conexión. Si pasó mucho tiempo, pide conectarse: sin sync no hay
// alarmas nuevas más allá de las 48 h ya programadas.
import { Mensaje } from '../ui/components';

const fmt = new Intl.DateTimeFormat('es-AR', { weekday: 'long', hour: '2-digit', minute: '2-digit', hour12: false });

export function textoEstadoSync({ ultimaSyncOk, pendientes, lecturasPendientes = 0 }, ahora = new Date()) {
  const partes = [];
  if (!ultimaSyncOk) partes.push('Todavía no se pudo sincronizar.');
  else partes.push(`Última sincronización: ${fmt.format(new Date(ultimaSyncOk))}.`);
  if (pendientes > 0) {
    partes.push(pendientes === 1 ? '1 confirmación esperando conexión.' : `${pendientes} confirmaciones esperando conexión.`);
  }
  if (lecturasPendientes > 0) {
    partes.push(lecturasPendientes === 1 ? '1 medición de salud esperando conexión.' : `${lecturasPendientes} mediciones de salud esperando conexión.`);
  }
  const horas = ultimaSyncOk ? (ahora - new Date(ultimaSyncOk)) / 3600000 : Infinity;
  const tipo = horas > 24 ? 'aviso' : 'ok';
  if (horas > 24) partes.push('Conectate a internet para mantener tus recordatorios al día.');
  return { tipo, texto: partes.join(' ') };
}

export function EstadoSync({ estado }) {
  if (!estado) return null;
  const { tipo, texto } = textoEstadoSync(estado);
  return <Mensaje tipo={tipo}>{texto}</Mensaje>;
}
