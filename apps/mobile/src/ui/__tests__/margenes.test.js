// Márgenes del sistema (edge-to-edge): el último botón no queda debajo de la barra
// de navegación y, con el teclado abierto, se puede llegar a todos los campos.
// Encontrado en la línea base del A52 (fila 4, paso 9, 2026-11-23).
import { act, render, screen } from '@testing-library/react-native';
import { Keyboard, ScrollView, Text } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { NIVELES_ORDEN } from '@rv/client';
import { conNivel } from '../../testing/conNivel';
import { Pantalla } from '../components';
import { margenInferior } from '../margenes';

function relleno(estilo) {
  return Object.assign({}, ...[estilo].flat(Infinity).filter(Boolean)).paddingBottom;
}

describe('margenInferior', () => {
  it('suma la barra de navegación al relleno propio', () => {
    expect(margenInferior({ base: 20, barra: 48 })).toBe(68);
  });
  it('con el teclado abierto suma también su altura', () => {
    expect(margenInferior({ base: 20, barra: 48, teclado: 300 })).toBe(368);
  });
  it('sin barra ni teclado queda el relleno propio', () => {
    expect(margenInferior({ base: 20 })).toBe(20);
  });
});

describe('Pantalla', () => {
  let oyentes;
  beforeEach(() => {
    oyentes = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation((evento, fn) => {
      oyentes[evento] = fn;
      return { remove: jest.fn() };
    });
  });
  afterEach(() => jest.restoreAllMocks());

  function dibujar(nivel = 'estandar') {
    return render(
      <SafeAreaInsetsContext.Provider value={{ top: 0, right: 0, bottom: 48, left: 0 }}>
        {conNivel(nivel, <Pantalla><Text>Último</Text></Pantalla>)}
      </SafeAreaInsetsContext.Provider>,
    );
  }
  const contenedor = () => screen.UNSAFE_getByType(ScrollView).props.contentContainerStyle;

  it.each(NIVELES_ORDEN)('nivel %s: deja lugar para la barra de navegación', (nivel) => {
    dibujar(nivel);
    expect(relleno(contenedor())).toBe(68);
  });

  it('con el teclado abierto agrega su altura y la quita al cerrarse', () => {
    dibujar();
    act(() => oyentes.keyboardDidShow({ endCoordinates: { height: 300 } }));
    expect(relleno(contenedor())).toBe(368);
    act(() => oyentes.keyboardDidHide());
    expect(relleno(contenedor())).toBe(68);
  });

  it('sin proveedor de áreas seguras la barra cuenta como 0', () => {
    render(conNivel('estandar', <Pantalla><Text>Último</Text></Pantalla>));
    expect(relleno(contenedor())).toBe(20);
  });
});
