# App móvil — Recordatorio Vital

App del adulto mayor y del cuidador (vista según el rol). Expo SDK 57 + React Native, con un *development build* propio (no Expo Go). Esta carpeta queda **fuera de los workspaces de npm** del monorepo: tiene su propio `node_modules`.

## Requisitos (una sola vez)

1. **Node ≥ 20.19.4.** Expo SDK 57 no soporta versiones anteriores:
   ```bash
   nvm install 22
   nvm use 22
   ```
2. **Android Studio** (https://developer.android.com/studio). Al instalarlo, incluí:
   - Android SDK, SDK Platform-Tools y Android Emulator;
   - un dispositivo virtual (*Device Manager* → *Create device*) con imagen **Google Play** (hace falta para FCM).
3. **Variables de entorno de Windows:**
   - `ANDROID_HOME = %LOCALAPPDATA%\Android\Sdk`;
   - agregar `%ANDROID_HOME%\platform-tools` al `Path`;
   - `JAVA_HOME = C:\Program Files\Android\Android Studio\jbr` (el JDK que trae Android Studio).
4. **Teléfono físico:**
   - activar *Opciones de desarrollador* y *Depuración USB*;
   - conectarlo por cable y verificar con `adb devices`.
5. **Firebase** (necesario desde la etapa 3.4; la app compila sin esto):
   1. https://console.firebase.google.com → *Agregar proyecto* (Analytics no hace falta).
   2. *Agregar app* → Android → paquete `com.recordatoriovital.app`.
   3. Descargar `google-services.json` y copiarlo a `apps/mobile/` (está en `.gitignore`).
   4. *Configuración del proyecto* → *Cuentas de servicio* → *Generar nueva clave privada*. Ese JSON es del **backend** (notifications); guardalo fuera del repo.

## Desarrollo

```bash
cd apps/mobile
npm install
cp .env.example .env     # ajustar EXPO_PUBLIC_API_URL con la IP de la PC
npm run android          # compila e instala el development build (la primera vez tarda)
npm start                # en adelante, alcanza con levantar el bundler
```

- **Backend:** tiene que estar levantado (`docker compose up -d` en la raíz).
- **Emulador:** ve a la PC como `10.0.2.2` (es el valor por defecto si no hay `.env`).
- **Teléfono:** tiene que estar en la misma red Wi-Fi que la PC.
- **Firewall de Windows:** si bloquea el puerto 3000, el teléfono no llega al gateway.
- **Cuándo recompilar:** solo hace falta volver a correr `npm run android` al agregar módulos nativos o cambiar `app.config.js`.

## Tests

```bash
npm test
```

## Estructura

```
src/
├── app/      # pantallas (Expo Router: cada archivo es una ruta)
├── api/      # cliente HTTP del gateway
├── auth/     # sesión y tokens (etapa 3.1)
├── db/       # SQLite local (etapa 3.3)
└── sync/     # sincronización y alarmas locales (etapa 3.3)
```
