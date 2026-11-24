package com.recordatoriovital.watch.caidas

import kotlin.math.abs

// Diagnóstico para calibrar el detector en el reloj (paso 14 del checklist de
// caídas; línea base del 2026-11-24: sobre el colchón, con la pantalla encendida,
// no alertaba). NO cambia el comportamiento: mira las mismas muestras que el
// detector y, por cada movimiento brusco, resume las tres fases con los números
// reales. Solo magnitudes y tiempos: ningún dato personal, y no sale del reloj
// (se escribe en el log del sistema, que se lee por adb).
//
// Kotlin puro: se prueba con las series sintéticas de los tests del detector.
class DiagnosticoCaidas(
    private val u: UmbralesCaida = UmbralesCaida(),
    private val picoMinimoG: Double = 1.8, // qué cuenta como movimiento brusco
) {
    data class Resumen(
        val picoG: Double,
        val minimoAntesG: Double,     // el valor más bajo en los 1,5 s antes del pico
        val msBajo05: Long,           // racha más larga por debajo del umbral de caída libre (0,6 g)
        val msBajo07: Long,           // ídem por debajo de 0,7 g (por si el umbral es muy estricto)
        val desvioQuietudG: Double,   // mayor |g − 1| entre 1 s y 3 s después del pico
        val dtMedioMs: Double,        // separación media entre muestras (¿llegan a 50 Hz?)
        val faseQueFalla: String,     // "ninguna", "caida_libre", "impacto" o "quietud"
    ) {
        fun texto() = "pico=%.2fg min_antes=%.2fg bajo_umbral=%dms bajo0.7=%dms desvio_quietud=%.2fg dt=%.1fms falla=%s"
            .format(picoG, minimoAntesG, msBajo05, msBajo07, desvioQuietudG, dtMedioMs, faseQueFalla)
    }

    private val ventana = ArrayDeque<Pair<Long, Double>>() // (t, g) de los últimos segundos
    private var picoPendiente: Pair<Long, Double>? = null
    private var ultimoInforme: Long? = null

    // Devuelve un resumen cuando terminó de observar un movimiento brusco (3 s
    // después del pico); null en cualquier otro caso.
    fun agregar(m: Muestra): Resumen? {
        val t = m.tMs
        val g = m.magnitudG
        ventana.addLast(t to g)
        while (ventana.isNotEmpty() && t - ventana.first().first > 6_000) ventana.removeFirst()

        val pendiente = picoPendiente
        if (pendiente == null) {
            if (g >= picoMinimoG && (ultimoInforme == null || t - ultimoInforme!! > 5_000)) picoPendiente = t to g
            return null
        }
        if (t - pendiente.first < 1_000 && g > pendiente.second) picoPendiente = t to g // el pico real
        val pico = picoPendiente!!
        if (t - pico.first < 3_000) return null
        picoPendiente = null
        ultimoInforme = t
        return resumir(pico.first, pico.second)
    }

    private fun resumir(tPico: Long, picoG: Double): Resumen {
        val antes = ventana.filter { it.first in (tPico - 1_500) until tPico }
        val despues = ventana.filter { it.first in (tPico + u.esperaQuietudMs)..(tPico + u.esperaQuietudMs + u.quietudMs) }
        val msBajo05 = rachaMasLarga(antes, u.caidaLibreG)
        val desvio = despues.maxOfOrNull { abs(it.second - 1.0) } ?: Double.NaN
        val falla = when {
            picoG < u.impactoFuerteG && msBajo05 < u.caidaLibreMinMs -> "caida_libre"
            picoG <= u.impactoG -> "impacto"
            desvio.isNaN() || desvio > u.toleranciaQuietudG -> "quietud"
            else -> "ninguna"
        }
        val tiempos = ventana.map { it.first }
        val dt = if (tiempos.size > 1) (tiempos.last() - tiempos.first()).toDouble() / (tiempos.size - 1) else Double.NaN
        return Resumen(
            picoG = picoG,
            minimoAntesG = antes.minOfOrNull { it.second } ?: Double.NaN,
            msBajo05 = msBajo05,
            msBajo07 = rachaMasLarga(antes, 0.7),
            desvioQuietudG = desvio,
            dtMedioMs = dt,
            faseQueFalla = falla,
        )
    }

    private fun rachaMasLarga(muestras: List<Pair<Long, Double>>, umbral: Double): Long {
        var mejor = 0L
        var desde: Long? = null
        for ((t, g) in muestras) {
            if (g < umbral) {
                if (desde == null) desde = t
                mejor = maxOf(mejor, t - desde)
            } else {
                desde = null
            }
        }
        return mejor
    }
}
