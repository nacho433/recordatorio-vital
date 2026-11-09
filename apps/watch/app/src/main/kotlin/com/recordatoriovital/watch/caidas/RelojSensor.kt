package com.recordatoriovital.watch.caidas

import java.time.Instant

// Las muestras del sensor traen su marca de tiempo en nanosegundos desde el
// arranque del reloj (event.timestamp, base de SystemClock.elapsedRealtimeNanos).
// El detector trabaja en esa base (milisegundos), que no salta si cambia la hora.
// Para informar la caída se pasa a hora de pared una sola vez, al detectarla.
object RelojSensor {
    fun aMs(timestampNs: Long): Long = timestampNs / 1_000_000

    // Instante de pared de una muestra: la hora actual menos cuánto hace que se tomó
    fun aInstante(muestraMs: Long, ahoraMs: Long, ahoraDesdeArranqueMs: Long): Instant =
        Instant.ofEpochMilli(ahoraMs - (ahoraDesdeArranqueMs - muestraMs))
}
