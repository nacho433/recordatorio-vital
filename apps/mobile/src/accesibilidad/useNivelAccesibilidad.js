// Nivel de accesibilidad vigente en el teléfono (Fase 8.1). Se lee del perfil
// local al abrir (funciona sin red) y se actualiza cuando cambia: al elegirlo a
// mano, al aceptar una sugerencia o al conciliarlo con auth.
import { useEffect, useState } from 'react';
import { motor } from '../sync';

export function useNivelAccesibilidad() {
  const [nivel, setNivel] = useState('estandar');
  useEffect(() => {
    let activo = true;
    const cargar = () => motor.perfilAccesibilidad()
      .then((p) => { if (activo) setNivel(p.nivel); })
      .catch(() => {});
    cargar();
    const baja = motor.suscribir(cargar);
    return () => { activo = false; baja(); };
  }, []);
  return nivel;
}
