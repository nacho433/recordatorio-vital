import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

afterEach(() => cleanup());

// jsdom no implementa ResizeObserver (lo usa el contenedor de los gráficos)
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
