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
      // (Health Connect y health.READ_BLOOD_PRESSURE se retiraron en la 6R.1b:
      // la presión se carga a mano, docs/decision-fase6.md)
      // - ACCESS_BACKGROUND_LOCATION (6U.4a): responder pedidos de ubicación con la
      //   app cerrada (también lo agrega el plugin de expo-location; se explicita)
      permissions: ['android.permission.SCHEDULE_EXACT_ALARM', 'android.permission.ACCESS_BACKGROUND_LOCATION'],
      ...(hasGoogleServices && { googleServicesFile: GOOGLE_SERVICES }),
    },
    web: { favicon: './assets/favicon.png' },
    plugins: [
      'expo-router',
      'expo-secure-store',
      'expo-sqlite',
      'expo-background-task',
      ['expo-notifications', { defaultChannel: 'recordatorios' }],
      // minSdkVersion 29 (Android 10) desde la 6R.5b (D3): lo exige el Samsung
      // Health Data SDK de la presión automática. El piloto usa Android 13+.
      ['expo-build-properties', { android: { usesCleartextTraffic: !IS_PROD, minSdkVersion: 29 } }],
      // Confirmación por voz: reconocimiento en el dispositivo (el audio no sale del teléfono)
      ['expo-speech-recognition', {
        microphonePermission: 'Recordatorio Vital usa el micrófono para que puedas responder con la voz si ya tomaste tu remedio. El audio no sale del teléfono.',
        speechRecognitionPermission: 'Recordatorio Vital reconoce tu respuesta en el teléfono para confirmar las tomas.',
      }],
      // Ubicación:
      // - botón de ayuda (Fase 6.3): opcional, se pide en la explicación del botón;
      // - Fase 6U.4a: "Permitir todo el tiempo" para responder, con la app cerrada,
      //   los pedidos de los acompañantes a los que la persona dio el permiso, y en
      //   una caída (docs/fase-6u-ubicacion.md). No hay rastreo continuo: el
      //   teléfono obtiene la posición solo al llegar un pedido.
      ['expo-location', {
        locationWhenInUsePermission: 'Si pedís ayuda, Recordatorio Vital puede incluir dónde estás en el aviso a tus acompañantes.',
        locationAlwaysAndWhenInUsePermission: 'Recordatorio Vital usa tu ubicación solo cuando un acompañante al que le diste permiso la pide o cuando se detecta una caída, aunque la app esté cerrada. Siempre te avisa quién la consultó.',
        isAndroidBackgroundLocationEnabled: true,
        isIosBackgroundLocationEnabled: false,
      }],
    ],
  },
};
