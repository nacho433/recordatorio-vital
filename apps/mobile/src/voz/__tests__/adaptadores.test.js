// Adaptador de reconocimiento: en el A52 (línea base, 2026-11-23) el reconocedor
// en el dispositivo entregaba solo resultados parciales y nunca el final.
const oyentes = {};
jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    addListener: jest.fn((ev, fn) => { oyentes[ev] = fn; return { remove: jest.fn() }; }),
    start: jest.fn(),
    abort: jest.fn(),
  },
}));
jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn() }));
import { ExpoSpeechRecognitionModule as R } from 'expo-speech-recognition';
import { stt } from '../adaptadores';

const res = (t, isFinal) => ({ isFinal, results: [{ transcript: t }] });

describe('stt.escuchar', () => {
  beforeEach(() => { jest.useFakeTimers(); R.start.mockClear(); });
  afterEach(() => jest.useRealTimers());

  it('pide resultados parciales en el idioma indicado, en el dispositivo', () => {
    stt.escuchar({ idioma: 'es-US' });
    expect(R.start).toHaveBeenCalledWith(expect.objectContaining({ lang: 'es-US', interimResults: true, requiresOnDeviceRecognition: true }));
  });

  it('con resultado final, usa el final', async () => {
    const p = stt.escuchar({ idioma: 'es-US' });
    oyentes.result(res('sí', false));
    oyentes.result(res('sí ya la tomé', true));
    expect(await p).toEqual({ alternativas: ['sí ya la tomé'] });
  });

  it('sin resultado final, al terminar usa el último parcial (A52)', async () => {
    const p = stt.escuchar({ idioma: 'es-US' });
    oyentes.result(res('sí', false));
    oyentes.result(res('sí ya la tomé', false));
    oyentes.end();
    expect(await p).toEqual({ alternativas: ['sí ya la tomé'] });
  });

  it('un parcial vacío no borra lo ya escuchado, y el tope de tiempo también lo usa', async () => {
    const p = stt.escuchar({ idioma: 'es-US', timeoutMs: 5000 });
    oyentes.result(res('no', false));
    oyentes.result({ isFinal: false, results: [] });
    jest.advanceTimersByTime(5000);
    expect(await p).toEqual({ alternativas: ['no'] });
  });

  it('sin nada escuchado, alternativas vacías (no entendí)', async () => {
    const p = stt.escuchar({ idioma: 'es-US' });
    oyentes.error({ error: 'no-speech' });
    expect(await p).toEqual({ alternativas: [] });
  });
});
