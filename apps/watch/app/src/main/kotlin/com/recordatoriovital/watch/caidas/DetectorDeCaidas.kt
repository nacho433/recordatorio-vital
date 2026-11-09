package com.recordatoriovital.watch.caidas

import kotlin.math.abs
import kotlin.math.sqrt

// Detector de caídas (Fase 6R.3a, docs/decision-fase6.md): algoritmo PROPIO,
// explicable y ajustable, sobre la magnitud de la aceleración. Kotlin puro: no
// depende de Android, así se prueba con series sintéticas.
//
// Patrón clásico de tres fases:
//   1. caída libre: la magnitud baja de `caidaLibreG` durante al menos
//      `caidaLibreMinMs` (el cuerpo "pierde peso" al caer);
//   2. impacto: un pico mayor a `impactoG` dentro de `ventanaImpactoMs` después
//      de la caída libre;
//   3. inmovilidad: pasado `esperaQuietudMs` desde el impacto (rebotes, apoyo),
//      la magnitud se queda en 1 g ± `toleranciaQuietudG` durante `quietudMs`.
//
// LÍMITE DECLARADO: apunta a caídas DURAS. Un desmayo lento o un deslizamiento
// (sin caída libre ni impacto) no se detecta: el botón "Necesito ayuda" es el
// respaldo. Tampoco distingue el reloj puesto del reloj suelto que se cae: eso
// lo filtra el servicio con el sensor de muñeca (6R.3b).

const val GRAVEDAD = 9.80665 // m/s² por g

// Valores de ARRANQUE, a calibrar en el dispositivo (no son constantes definitivas)
data class UmbralesCaida(
    val caidaLibreG: Double = 0.5,
    val caidaLibreMinMs: Long = 100,
    val impactoG: Double = 2.5,
    val ventanaImpactoMs: Long = 1_000,
    val esperaQuietudMs: Long = 1_000,
    val quietudMs: Long = 2_000,
    val toleranciaQuietudG: Double = 0.3,
)

// Una muestra del acelerómetro tal como la entrega Android (m/s²)
data class Muestra(val tMs: Long, val x: Float, val y: Float, val z: Float) {
    val magnitudG: Double get() = sqrt((x * x + y * y + z * z).toDouble()) / GRAVEDAD
}

class DetectorDeCaidas(private val u: UmbralesCaida = UmbralesCaida()) {
    private sealed interface Estado {
        data object Reposo : Estado
        data class EnCaidaLibre(val desde: Long) : Estado
        data class BuscandoImpacto(val finCaidaLibre: Long) : Estado
        data class TrasImpacto(val impacto: Long) : Estado
        data class EvaluandoQuietud(val impacto: Long, val desde: Long) : Estado
    }

    private var estado: Estado = Estado.Reposo

    // Procesa una muestra. Devuelve el instante del impacto (ms) cuando se
    // completa el patrón de una caída; null en cualquier otro caso.
    fun agregar(m: Muestra): Long? {
        val g = m.magnitudG
        val t = m.tMs
        when (val e = estado) {
            Estado.Reposo -> if (g < u.caidaLibreG) estado = Estado.EnCaidaLibre(t)

            is Estado.EnCaidaLibre -> if (g >= u.caidaLibreG) {
                estado = if (t - e.desde >= u.caidaLibreMinMs) Estado.BuscandoImpacto(t) else Estado.Reposo
                return agregarEnBusqueda(g, t) // la misma muestra puede ser el impacto
            }

            is Estado.BuscandoImpacto -> return agregarEnBusqueda(g, t)

            is Estado.TrasImpacto -> if (t - e.impacto >= u.esperaQuietudMs) {
                estado = Estado.EvaluandoQuietud(e.impacto, t)
                return evaluarQuietud(g, t)
            }

            is Estado.EvaluandoQuietud -> return evaluarQuietud(g, t)
        }
        return null
    }

    fun reiniciar() {
        estado = Estado.Reposo
    }

    private fun agregarEnBusqueda(g: Double, t: Long): Long? {
        val e = estado as? Estado.BuscandoImpacto ?: return null
        when {
            g > u.impactoG -> estado = Estado.TrasImpacto(t)
            t - e.finCaidaLibre > u.ventanaImpactoMs -> estado = Estado.Reposo
            g < u.caidaLibreG -> estado = Estado.EnCaidaLibre(t) // otra caída libre: se reempieza
        }
        return null
    }

    private fun evaluarQuietud(g: Double, t: Long): Long? {
        val e = estado as? Estado.EvaluandoQuietud ?: return null
        if (abs(g - 1.0) > u.toleranciaQuietudG) {
            estado = Estado.Reposo // se movió o se levantó: no hay alerta (queda el botón de ayuda)
            return null
        }
        if (t - e.desde >= u.quietudMs) {
            estado = Estado.Reposo
            return e.impacto
        }
        return null
    }
}
