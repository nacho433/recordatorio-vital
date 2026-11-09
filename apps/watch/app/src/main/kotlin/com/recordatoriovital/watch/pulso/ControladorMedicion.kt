package com.recordatoriovital.watch.pulso

import java.time.Instant
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.mapNotNull
import kotlinx.coroutines.withTimeoutOrNull

// Lo que entrega el sensor mientras mide (adaptador: MedidorHealthServices)
sealed interface EventoSensor {
    data class Muestra(val bpm: Double, val confiable: Boolean) : EventoSensor
    data object FueraDeLaMuneca : EventoSensor
}

interface Medidor {
    suspend fun disponible(): Boolean
    fun medir(): Flow<EventoSensor> // al cancelar la colección se deja de medir
}

// Guarda la lectura para el teléfono (adaptador: EnvioDataLayer)
fun interface Enviador {
    suspend fun enviar(lectura: LecturaPulso)
}

sealed interface Resultado {
    data class Guardada(val lectura: LecturaPulso) : Resultado
    data class Error(val mensaje: String) : Resultado
}

private class FueraDeLaMunecaException : Exception()

// Una medición a demanda (decisión 6R.2): la persona toca "Medir mi pulso", se
// toman muestras hasta tener suficientes y se guarda UNA lectura. Sin pulso
// continuo ni lectura en segundo plano.
class ControladorMedicion(
    private val medidor: Medidor,
    private val enviador: Enviador,
    private val ahora: () -> Instant,
    private val generarId: () -> String,
    private val limiteMs: Long = 45_000,
    private val muestrasNecesarias: Int = 5,
) {
    suspend fun disponible(): Boolean = runCatching { medidor.disponible() }.getOrDefault(false)

    suspend fun medir(): Resultado {
        val selector = SelectorDePulso(muestrasNecesarias)
        val pulso = try {
            withTimeoutOrNull(limiteMs) {
                medidor.medir().mapNotNull { evento ->
                    when (evento) {
                        is EventoSensor.FueraDeLaMuneca -> throw FueraDeLaMunecaException()
                        is EventoSensor.Muestra -> selector.agregar(evento.bpm, evento.confiable)
                    }
                }.first()
            }
        } catch (_: FueraDeLaMunecaException) {
            return Resultado.Error(Textos.FUERA_DE_LA_MUNECA)
        }
        if (pulso == null) return Resultado.Error(Textos.SIN_MEDICION)
        return guardar(LecturaPulso.crear(generarId(), pulso, ahora()))
    }

    // Solo en compilaciones de desarrollo: prueba el camino reloj → teléfono →
    // servidor sin depender del sensor (checklist de dispositivo, cuenta de prueba)
    suspend fun enviarPrueba(): Resultado = guardar(LecturaPulso.crear(generarId(), PULSO_DE_PRUEBA, ahora()))

    private suspend fun guardar(lectura: LecturaPulso): Resultado = try {
        enviador.enviar(lectura)
        Resultado.Guardada(lectura)
    } catch (e: Exception) {
        Resultado.Error(Textos.NO_SE_GUARDO)
    }

    companion object {
        const val PULSO_DE_PRUEBA = 60
    }
}
