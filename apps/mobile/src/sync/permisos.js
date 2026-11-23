// Permisos de Android necesarios para que los recordatorios suenen.
// - Notificaciones (Android 13+): diálogo del sistema.
// - Alarmas exactas (Android 12+): Android 14 no lo concede por defecto y solo
//   se otorga desde una pantalla de ajustes. Se explica antes en lenguaje simple
//   y se ofrece una sola vez (queda registrado en sync_meta).
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as IntentLauncher from 'expo-intent-launcher';
import Constants from 'expo-constants';
import { getDb } from '../db/database';
import * as metaRepo from '../db/metaRepo';
import { alarmasNativas } from '../../modules/rv-alarmas';

export async function pedirPermisoNotificaciones() {
  const actual = await Notifications.getPermissionsAsync();
  if (actual.granted) return true;
  const pedido = await Notifications.requestPermissionsAsync();
  return pedido.granted;
}

export const requiereAlarmaExacta = () => Platform.OS === 'android' && Platform.Version >= 31;

export async function debeOfrecerAlarmaExacta() {
  if (!requiereAlarmaExacta()) return false;
  return !(await metaRepo.leer(await getDb(), metaRepo.CLAVES.PERMISO_ALARMA_PEDIDO));
}

export async function abrirAjusteAlarmaExacta() {
  const paquete = Constants.expoConfig?.android?.package ?? 'com.recordatoriovital.app';
  await metaRepo.escribir(await getDb(), metaRepo.CLAVES.PERMISO_ALARMA_PEDIDO, new Date().toISOString());
  try {
    await IntentLauncher.startActivityAsync('android.settings.REQUEST_SCHEDULE_EXACT_ALARM', { data: `package:${paquete}` });
  } catch {
    await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.APPLICATION_DETAILS_SETTINGS, { data: `package:${paquete}` });
  }
}

// Alarma nativa (docs/fase-3-alarma-nativa.md): la pantalla completa sobre el
// bloqueo necesita, en Android 14+, un permiso que se da a mano. Sin él, la
// alarma suena igual, pero se ve como notificación. Se ofrece mientras falte.
export async function debeOfrecerPantallaCompleta() {
  if (!alarmasNativas) return false;
  return !(await alarmasNativas.pantallaCompletaPermitida());
}

export const abrirAjustePantallaCompleta = () => alarmasNativas?.abrirAjustePantallaCompleta();
