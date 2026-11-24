package com.recordatoriovital.watch.caidas

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

// Al reiniciar el reloj o al ACTUALIZAR la app, la detección vuelve a activarse
// sola si la persona la había activado. Al actualizar, Android detiene el servicio:
// sin esto, la pantalla seguía diciendo "activa" sin vigilar (línea base del
// 2026-11-24).
class ReceptorArranque : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val accion = intent.action
        val reinicio = accion == Intent.ACTION_BOOT_COMPLETED || accion == Intent.ACTION_MY_PACKAGE_REPLACED
        if (reinicio && Grafo.almacen(context).activa) {
            ServicioCaidas.iniciar(context)
        }
    }
}
