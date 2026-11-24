// Adaptadores de voz: el único lugar que usa los módulos nativos.
// - Texto a voz: expo-speech (oficial de Expo), con la voz del sistema.
// - Voz a texto: expo-speech-recognition, SIEMPRE en el dispositivo
//   (requiresOnDeviceRecognition): el audio no sale del teléfono.
// Si hubiera que reemplazar un módulo, solo cambia este archivo.
import { Platform } from 'react-native';
import * as Speech from 'expo-speech';
import { ExpoSpeechRecognitionModule as Reconocedor } from 'expo-speech-recognition';
import { evaluarDisponibilidad } from './disponibilidad';

// Servicio de reconocimiento en el dispositivo de Google (Android 13+)
const SERVICIO_EN_DISPOSITIVO = 'com.google.android.as';

export const tts = {
  hablar(texto, { idioma = 'es-AR' } = {}) {
    return new Promise((resolve) => {
      Speech.speak(texto, {
        language: idioma,
        rate: 0.9, // un poco más lento que lo normal
        onDone: resolve,
        onStopped: resolve,
        onError: resolve, // si falla la voz, la pantalla igual muestra el texto
      });
    });
  },
  detener() { Speech.stop(); },
};

export const stt = {
  async disponibilidad() {
    let locales = [];
    let instalados = [];
    try {
      const r = await Reconocedor.getSupportedLocales({ androidRecognitionServicePackage: SERVICIO_EN_DISPOSITIVO });
      locales = r.locales ?? [];
      instalados = r.installedLocales ?? [];
    } catch {
      // sin servicio en el dispositivo: lo resuelve evaluarDisponibilidad
    }
    return evaluarDisponibilidad({
      plataforma: Platform.OS,
      version: Platform.Version,
      reconocimientoDisponible: Reconocedor.isRecognitionAvailable(),
      enDispositivo: Reconocedor.supportsOnDeviceRecognition(),
      locales,
      instalados,
    });
  },

  async pedirPermiso() {
    const actual = await Reconocedor.getPermissionsAsync();
    if (actual.granted) return true;
    return (await Reconocedor.requestPermissionsAsync()).granted;
  },

  async descargarIdioma(idioma) {
    const r = await Reconocedor.androidTriggerOfflineModelDownload({ locale: idioma });
    return r.status;
  },

  // Escucha una respuesta. Resuelve { alternativas } o { error } y nunca rechaza.
  // En el A52 (línea base, 2026-11-23) el reconocedor en el dispositivo entregaba
  // solo resultados PARCIALES y nunca el final: se guarda el último parcial y se
  // usa al terminar la escucha (fin de la voz, silencio o tope de tiempo).
  escuchar({ idioma, timeoutMs = 8000 }) {
    return new Promise((resolve) => {
      const subs = [];
      let terminado = false;
      let ultimas = [];
      const fin = (valor) => {
        if (terminado) return;
        terminado = true;
        clearTimeout(timer);
        subs.forEach((s) => s.remove());
        resolve(valor);
      };
      subs.push(Reconocedor.addListener('result', (e) => {
        const alternativas = (e.results ?? []).map((r) => r.transcript).filter(Boolean);
        if (e.isFinal) fin({ alternativas: alternativas.length ? alternativas : ultimas });
        else if (alternativas.length) ultimas = alternativas;
      }));
      subs.push(Reconocedor.addListener('error', (e) => {
        // no-speech / speech-timeout: la persona no dijo nada → se trata como "no entendí"
        if (e.error === 'no-speech' || e.error === 'speech-timeout') fin({ alternativas: ultimas });
        else if (e.error === 'not-allowed') fin({ error: 'permiso' });
        else fin({ error: e.error || 'desconocido' });
      }));
      subs.push(Reconocedor.addListener('end', () => fin({ alternativas: ultimas })));
      const timer = setTimeout(() => { Reconocedor.abort(); fin({ alternativas: ultimas }); }, timeoutMs);

      Reconocedor.start({
        lang: idioma,
        interimResults: true, // ver arriba: algunos reconocedores solo dan parciales
        maxAlternatives: 3,
        continuous: false,
        requiresOnDeviceRecognition: true,
        androidIntentOptions: { EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 1500 },
      });
    });
  },

  cancelar() { Reconocedor.abort(); },
};
