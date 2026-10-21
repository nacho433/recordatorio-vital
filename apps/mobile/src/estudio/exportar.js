// Escribe el CSV y abre la hoja de compartir del teléfono (Fase 8.2b). Es el
// único archivo que usa los módulos nativos (expo-file-system, expo-sharing).
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export async function compartirCSV(nombre, contenido) {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Compartir no está disponible en este teléfono');
  const archivo = new File(Paths.cache, nombre);
  if (archivo.exists) archivo.delete();
  archivo.create();
  archivo.write(contenido);
  await Sharing.shareAsync(archivo.uri, { mimeType: 'text/csv', dialogTitle: 'Exportar sesiones de estudio', UTI: 'public.comma-separated-values-text' });
}
