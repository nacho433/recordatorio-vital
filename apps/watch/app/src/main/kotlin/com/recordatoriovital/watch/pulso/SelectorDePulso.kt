package com.recordatoriovital.watch.pulso

import kotlin.math.roundToInt

// Elige el valor de una medición a partir de las muestras que entrega Health
// Services mientras mide. Descarta las que el sensor marca como poco confiables
// (mal contacto, movimiento) y las que quedan fuera del rango técnico; con
// `necesarias` muestras válidas devuelve la MEDIANA, que aguanta mejor un
// valor aislado por movimiento que el promedio.
class SelectorDePulso(private val necesarias: Int = 5) {
    private val validas = mutableListOf<Double>()

    init {
        require(necesarias >= 1)
    }

    // Devuelve el pulso elegido cuando ya hay suficientes muestras válidas
    fun agregar(bpm: Double, confiable: Boolean): Int? {
        if (!confiable || bpm.isNaN() || bpm.isInfinite()) return null
        if (bpm.roundToInt() !in RangoPulso.MIN..RangoPulso.MAX) return null
        validas += bpm
        if (validas.size < necesarias) return null
        val ordenadas = validas.sorted()
        val medio = ordenadas.size / 2
        val mediana = if (ordenadas.size % 2 == 1) ordenadas[medio] else (ordenadas[medio - 1] + ordenadas[medio]) / 2
        return mediana.roundToInt()
    }
}
