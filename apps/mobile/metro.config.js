// Metro (empaquetador de React Native). La app está fuera de los workspaces de
// npm, pero usa el paquete compartido @rv/client (packages/client) por medio de
// una dependencia "file:" (enlace simbólico). Metro tiene que vigilar esa carpeta.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

config.watchFolders = [...(config.watchFolders || []), path.resolve(__dirname, '../../packages/client')];
// Las dependencias que usa el código compilado del paquete (p. ej. @babel/runtime)
// se resuelven desde el node_modules de la app
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];

module.exports = config;
