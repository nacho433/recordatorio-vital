package com.recordatoriovital.watch.caidas

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

// Al reiniciar el reloj, la detección vuelve a activarse sola si la persona la
// había activado (se verifica en el checklist del reloj)
class ReceptorArranque : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED && Grafo.almacen(context).activa) {
            ServicioCaidas.iniciar(context)
        }
    }
}
