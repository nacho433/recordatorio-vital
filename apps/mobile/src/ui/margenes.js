// Márgenes del sistema (línea base en el A52, 2026-11-23). La app se dibuja de
// borde a borde (edge-to-edge, el modo del SDK): Android NO achica la ventana al
// abrir el teclado ni reserva lugar para su barra de navegación. Sin estos
// márgenes, el último botón de cada pantalla queda debajo de la barra y, con el
// teclado abierto, no se puede llegar a los otros campos ni a "Seguir".
//
// Solo agrega espacio al final del contenido: no mueve ni reordena nada (regla 7.6).
import { useContext, useEffect, useState } from 'react';
import { Keyboard } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

// Espacio al final del contenido: el relleno propio de la pantalla, más la barra
// de navegación y, con el teclado abierto, su altura.
export function margenInferior({ base = 0, barra = 0, teclado = 0 }) {
  return base + barra + (teclado > 0 ? teclado : 0);
}

// Altura del teclado en pantalla (0 si está cerrado)
export function useAlturaTeclado() {
  const [altura, setAltura] = useState(0);
  useEffect(() => {
    const abrir = Keyboard.addListener('keyboardDidShow', (e) => setAltura(e?.endCoordinates?.height ?? 0));
    const cerrar = Keyboard.addListener('keyboardDidHide', () => setAltura(0));
    return () => { abrir.remove(); cerrar.remove(); };
  }, []);
  return altura;
}

// Margen inferior para el contenedor desplazable de una pantalla. Sin proveedor de
// áreas seguras (en los tests) la barra cuenta como 0.
export function useMargenInferior(base = 0) {
  const insets = useContext(SafeAreaInsetsContext);
  const teclado = useAlturaTeclado();
  return { margen: margenInferior({ base, barra: insets?.bottom ?? 0, teclado }), teclado };
}
