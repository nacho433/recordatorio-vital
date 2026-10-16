// Configuración de Expo (dinámica para separar desarrollo de producción).
// - APP_VARIANT=production desactiva el HTTP sin TLS (en desarrollo el
//   gateway corre en la PC, por la LAN y sin certificado).
// - google-services.json (Firebase/FCM) no se versiona: se incluye solo si existe.
const fs = require('node:fs');
const path = require('node:path');

const IS_PROD = process.env.APP_VARIANT === 'production';
const GOOGLE_SERVICES = './google-services.json';
const hasGoogleServices = fs.existsSync(path.join(__dirname, GOOGLE_SERVICES));

module.exports = {
  expo: {
    name: 'Recordatorio Vital',
    slug: 'recordatorio-vital',
    scheme: 'recordatoriovital',
    version: '0.1.0',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'light',
    ios: {
      supportsTablet: true,
      bundleIdentifier: 'com.recordatoriovital.app',
    },
    android: {
      package: 'com.recordatoriovital.app',
      adaptiveIcon: {
        backgroundColor: '#E6F4FE',
        foregroundImage: './assets/android-icon-foreground.png',
        backgroundImage: './assets/android-icon-background.png',
        monochromeImage: './assets/android-icon-monochrome.png',
      },
      // - SCHEDULE_EXACT_ALARM: recordatorios de medicación a horario exacto (Android 12+)
      // - health.READ_BLOOD_PRESSURE: Health Connect (Fase 6.3b), SOLO leer presión.
      //   Sin lectura en segundo plano ni frecuencia cardíaca (decisiones de privacidad de la Fase 6)
      permissions: ['android.permission.SCHEDULE_EXACT_ALARM', 'android.permission.health.READ_BLOOD_PRESSURE'],
      ...(hasGoogleServices && { googleServicesFile: GOOGLE_SERVICES }),
    },
    web: { favicon: './assets/favicon.png' },
    plugins: [
      'expo-router',
      'expo-secure-store',
      'expo-sqlite',
      'expo-background-task',
      ['expo-notifications', { defaultChannel: 'recordatorios' }],
      // minSdkVersion 26: lo exige Health Connect (Android 8.0)
      ['expo-build-properties', { android: { usesCleartextTraffic: !IS_PROD, minSdkVersion: 26 } }],
      // Presión del reloj vía Health Connect (regla 7.5): registra el aviso de
      // privacidad y el delegado de permisos (lo hace el módulo, sin tocar MainActivity)
      'react-native-health-connect',
      // Confirmación por voz: reconocimiento en el dispositivo (el audio no sale del teléfono)
      ['expo-speech-recognition', {
        microphonePermission: 'Recordatorio Vital usa el micrófono para que puedas responder con la voz si ya tomaste tu remedio. El audio no sale del teléfono.',
        speechRecognitionPermission: 'Recordatorio Vital reconoce tu respuesta en el teléfono para confirmar las tomas.',
      }],
      // Botón de ayuda (Fase 6.3): ubicación opcional, solo con la app en uso;
      // nunca en segundo plano. Se pide una vez, en la explicación del botón.
      ['expo-location', {
        locationWhenInUsePermission: 'Si pedís ayuda, Recordatorio Vital puede incluir dónde estás en el aviso a tus acompañantes.',
        isAndroidBackgroundLocationEnabled: false,
        isIosBackgroundLocationEnabled: false,
      }],
    ],
  },
};
