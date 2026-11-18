// Fase 6U.4b: "Puede ver mi ubicación", por acompañante, con la procedencia del
// consentimiento (quién lo activó y cuándo). La persona siempre puede
// desactivarlo, lo haya activado ella o un acompañante con gestion_completa
// (autonomía primero, docs/fase-6u-ubicacion.md §4).
import { useState } from 'react';
import { Opciones, Parrafo } from '../ui/components';

const OPCIONES = [
  { valor: 'no', etiqueta: 'No' },
  { valor: 'si', etiqueta: 'Sí' },
];

const fecha = (iso) => new Date(iso).toLocaleDateString('es-AR');

export function textoProcedencia(rel, usuarioId) {
  if (!rel.puede_ver_ubicacion) return null;
  const cuando = rel.consentimiento_en ? ` el ${fecha(rel.consentimiento_en)}` : '';
  if (rel.consentimiento_por === usuarioId) return `Lo activaste vos${cuando}.`;
  const quien = rel.consentimiento_por_nombre ?? 'un acompañante';
  return `Lo activó ${quien}, que te acompaña${cuando}. Podés desactivarlo cuando quieras.`;
}

export function PermisoAcompanante({ rel, usuarioId, onCambiar }) {
  const [enviando, setEnviando] = useState(false);
  const procedencia = textoProcedencia(rel, usuarioId);

  async function cambiar(valor) {
    const puede = valor === 'si';
    if (enviando || puede === rel.puede_ver_ubicacion) return;
    setEnviando(true);
    try {
      await onCambiar(puede);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <Opciones
        etiqueta="¿Puede pedir dónde está tu teléfono?"
        opciones={OPCIONES}
        valor={rel.puede_ver_ubicacion ? 'si' : 'no'}
        onChange={cambiar}
      />
      {procedencia ? <Parrafo suave>{procedencia}</Parrafo> : null}
    </>
  );
}
