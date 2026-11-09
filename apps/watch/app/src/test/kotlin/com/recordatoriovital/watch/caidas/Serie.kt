package com.recordatoriovital.watch.caidas

import java.util.Random
import kotlin.math.PI
import kotlin.math.sin

// Series sintéticas del acelerómetro a 50 Hz (como el servicio), con ruido
// determinista (semilla fija): cada escenario se arma por tramos legibles.
class Serie(hz: Int = 50, semilla: Long = 1) {
    private val dt = 1000L / hz
    private val rng = Random(semilla)
    private var t = 0L
    val muestras = mutableListOf<Muestra>()

    // Instante de la próxima muestra (para saber dónde cae el impacto)
    val ahora: Long get() = t

    fun g(valorG: Double, ruidoG: Double = 0.02) = apply {
        val v = valorG + (rng.nextDouble() * 2 - 1) * ruidoG
        // La magnitud va en el eje z; x e y llevan un poco de ruido
        val ruido = { ((rng.nextDouble() * 2 - 1) * 0.01 * GRAVEDAD).toFloat() }
        muestras += Muestra(t, ruido(), ruido(), (v * GRAVEDAD).toFloat())
        t += dt
    }

    fun durante(ms: Long, ruidoG: Double = 0.02, valorG: (msDesdeInicio: Long) -> Double) = apply {
        repeat((ms / dt).toInt()) { i -> g(valorG(i * dt), ruidoG) }
    }

    fun quieto(ms: Long) = durante(ms) { 1.0 }

    fun caidaLibre(ms: Long, g: Double = 0.2) = durante(ms, ruidoG = 0.05) { g }

    // Pico breve (~60 ms, 3 muestras), como un golpe contra el piso
    fun impacto(picoG: Double = 3.5) = apply { g(1.6); g(picoG); g(2.0) }

    fun caminar(ms: Long) = durante(ms) { 1.2 + 0.6 * sin(2 * PI * 2.0 * it / 1000) } // 0,6 a 1,8 g

    fun trotar(ms: Long) = durante(ms) { 1.2 + 0.9 * sin(2 * PI * 3.0 * it / 1000) } // 0,3 a 2,1 g
}

// Corre el detector sobre la serie y devuelve los instantes de impacto detectados
fun detectar(serie: Serie, umbrales: UmbralesCaida = UmbralesCaida()): List<Long> {
    val detector = DetectorDeCaidas(umbrales)
    return serie.muestras.mapNotNull { detector.agregar(it) }
}
