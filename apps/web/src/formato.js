// Formatos de fecha y hora para el panel (hora local del navegador)
const fmtHora = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
const fmtFechaHora = new Intl.DateTimeFormat('es-AR', {
  weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false,
});

export const hora = (iso) => fmtHora.format(new Date(iso));
export const fechaHora = (iso) => fmtFechaHora.format(new Date(iso));

const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

// dias_semana: 0 = domingo … 6 = sábado
export function diasDeLaSemana(dias) {
  if (!dias || dias.length === 7) return 'Todos los días';
  // de lunes a domingo, como se lee habitualmente
  return [1, 2, 3, 4, 5, 6, 0].filter((d) => dias.includes(d)).map((d) => DIAS[d]).join(', ');
}

export const PERMISOS = {
  lectura: 'Solo ver',
  gestion_completa: 'Ver y ayudar a cargar',
};

export const ESTADOS_TOMA = {
  pendiente: { texto: 'Pendiente', clase: 'estado-pendiente' },
  notificado: { texto: 'Pendiente', clase: 'estado-pendiente' },
  confirmado: { texto: 'Tomada', clase: 'estado-ok' },
  omitido: { texto: 'No se confirmó', clase: 'estado-omitido' },
};

// Enlace a OpenStreetMap. Las coordenadas salen del panel SOLO si el cuidador
// hace clic: la página no carga mapas, imágenes ni scripts de OSM.
export const enlaceMapa = ({ lat, lon }) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`;
