// Mocks de módulos nativos que no existen en el entorno de Jest.
// Los tests de la conversación de voz usan adaptadores inyectados; estos mocks
// solo evitan que falle la importación en las pantallas.

jest.mock('expo-speech', () => ({
  speak: jest.fn((texto, opciones) => opciones?.onDone?.()),
  stop: jest.fn(),
  isSpeakingAsync: jest.fn(async () => false),
}));

jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    start: jest.fn(),
    stop: jest.fn(),
    abort: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
    getPermissionsAsync: jest.fn(async () => ({ granted: true })),
    isRecognitionAvailable: jest.fn(() => true),
    supportsOnDeviceRecognition: jest.fn(() => true),
    getSupportedLocales: jest.fn(async () => ({ locales: ['es-AR', 'es-ES'], installedLocales: ['es-AR'] })),
    androidTriggerOfflineModelDownload: jest.fn(async () => ({ status: 'download_success' })),
  },
  useSpeechRecognitionEvent: jest.fn(),
}));
