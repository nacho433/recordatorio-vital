package com.recordatoriovital.watch.pulso

import java.time.Instant
import java.time.temporal.ChronoUnit

// Rango TÉCNICO del pulso (que el número sea medible), el mismo que valida el
// servicio health y RANGOS_LECTURA de @rv/client. Nunca clínico (regla 7.1).
object RangoPulso {
    const val MIN = 20
    const val MAX = 250
}

// Una medición a demanda = una lectura (decisión 6R.2: sin ventanas de
// agregación). idOrigen es el UUID que se genera UNA vez, al medir, y viaja
// igual en cada reintento: el servidor no la registra dos veces.
data class LecturaPulso(val idOrigen: String, val frecuenciaCardiaca: Int, val medidoEn: Instant) {
    init {
        require(frecuenciaCardiaca in RangoPulso.MIN..RangoPulso.MAX) { "pulso fuera del rango técnico" }
    }

    companion object {
        // Milisegundos, como el ISO 8601 que genera JavaScript en el teléfono
        fun crear(idOrigen: String, frecuenciaCardiaca: Int, ahora: Instant) =
            LecturaPulso(idOrigen, frecuenciaCardiaca, ahora.truncatedTo(ChronoUnit.MILLIS))
    }
}
