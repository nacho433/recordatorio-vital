package com.recordatoriovital.watch.caidas

import android.content.Context
import android.os.PowerManager

// WakeLock PARCIAL (procesador despierto, pantalla apagada) solo durante la
// cuenta regresiva y el envío, con tope: si nunca se soltara, Android lo suelta
// al vencer. Requiere WAKE_LOCK (se otorga al instalar).
//
// Con CONTEO DE REFERENCIAS: cada detección toma una y la suelta una sola vez
// (ControladorAlerta lo garantiza). Así, el envío de una caída que termina no
// suelta el WakeLock que necesita la cuenta regresiva de otra que empezó después.
class DespertadorWakeLock(context: Context) : Despertador {
    private val bloqueo = context.getSystemService(PowerManager::class.java)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "RecordatorioVital:caida")
        .apply { setReferenceCounted(true) }

    override fun mantener(maxMs: Long) = bloqueo.acquire(maxMs)

    override fun soltar() {
        try {
            bloqueo.release()
        } catch (_: RuntimeException) {
            // Ya lo había soltado Android al vencer el tope: no hay nada que soltar
        }
    }
}
