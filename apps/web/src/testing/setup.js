// Matchers de jest-dom registrados a mano en el expect de esta corrida.
// '@testing-library/jest-dom/vitest' a veces se resolvía a su versión CJS, que
// hace require('vitest') y los registraba en OTRA instancia de expect: los tests
// fallaban de forma intermitente con "Invalid Chai property: toBeInTheDocument".
import * as matchers from '@testing-library/jest-dom/matchers';
import { afterEach, expect } from 'vitest';
import { cleanup } from '@testing-library/react';

expect.extend(matchers);

afterEach(() => cleanup());

// jsdom no implementa ResizeObserver (lo usa el contenedor de los gráficos)
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
