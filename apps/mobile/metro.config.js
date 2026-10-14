// Metro (empaquetador de React Native). La app está fuera de los workspaces de
// npm, pero usa el paquete compartido @rv/client (packages/client) por medio de
// una dependencia "file:" (enlace simbólico). Metro tiene que vigilar esa carpeta.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const APP_ENTRY = path.join(__dirname, 'package.json');

config.watchFolders = [...(config.watchFolders || []), path.resolve(__dirname, '../../packages/client')];

// Las dependencias que usa el código compilado del paquete (p. ej. @babel/runtime)
// se resuelven desde el node_modules de la app
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];

// React y React Native tienen que ser una sola instancia: aunque el monorepo tenga
// otra copia de React (la del panel web), el paquete compartido usa la de la app
const SINGLETONS = ['react', 'react-native'];
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const esSingleton = SINGLETONS.some((s) => moduleName === s || moduleName.startsWith(`${s}/`));
  const ctx = esSingleton ? { ...context, originModulePath: APP_ENTRY } : context;
  return ctx.resolveRequest(ctx, moduleName, platform);
};

module.exports = config;
