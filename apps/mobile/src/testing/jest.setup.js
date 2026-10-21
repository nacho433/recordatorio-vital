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

// Ubicación del botón de ayuda: sin permiso por defecto (cada test lo cambia)
jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: false })),
  getForegroundPermissionsAsync: jest.fn(async () => ({ granted: false })),
  getCurrentPositionAsync: jest.fn(async () => ({ coords: { latitude: -34.6037, longitude: -58.3816 } })),
  getLastKnownPositionAsync: jest.fn(async () => null),
}));

// Health Connect: los tests del adaptador y del motor usan dobles inyectados;
// este mock solo evita que falle la importación del módulo nativo
jest.mock('react-native-health-connect', () => ({
  SdkAvailabilityStatus: { SDK_UNAVAILABLE: 1, SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED: 2, SDK_AVAILABLE: 3 },
  getSdkStatus: jest.fn(async () => 3),
  initialize: jest.fn(async () => true),
  getGrantedPermissions: jest.fn(async () => []),
  requestPermission: jest.fn(async () => []),
  readRecords: jest.fn(async () => ({ records: [] })),
}));

// Exportación de las sesiones de estudio (8.2b): los tests usan dobles inyectados
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(async () => true), shareAsync: jest.fn(async () => {}) }));
jest.mock('expo-file-system', () => {
  class File {
    constructor(...partes) { this.uri = partes.map((p) => (typeof p === 'string' ? p : p.uri)).join('/'); this.exists = false; this.contenido = null; }
    create() { this.exists = true; }
    delete() { this.exists = false; }
    write(c) { this.contenido = c; }
  }
  return { File, Paths: { cache: { uri: 'file:///cache' } } };
});
