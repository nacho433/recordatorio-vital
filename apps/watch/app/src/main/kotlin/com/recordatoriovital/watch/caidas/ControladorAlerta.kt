package com.recordatoriovital.watch.caidas

import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

// Una caída detectada que va a salir del reloj: SOLO el evento, nunca el
// acelerómetro crudo (minimización de datos). detectadoEn es el instante del golpe.
data class EventoCaida(val idOrigen: String, val detectadoEn: Instant)

fun interface EnviadorCaida {
    suspend fun enviar(evento: EventoCaida)
}

// Contadores para calibrar los umbrales (decisión 6R.3): SOLO en el reloj, nunca
// se envían. Los ve quien supervisa en la pantalla del reloj.
enum class Contador { DETECCIONES, DESCARTES, AYUDA, SIN_RESPUESTA }

interface Contadores {
    fun sumar(contador: Contador)
    fun leer(): Map<Contador, Int>
    fun reiniciar()
}

// Mantiene el procesador despierto durante la cuenta regresiva y el envío: con
// la pantalla apagada, un delay de corrutinas no avanza si el procesador se
// duerme, y los 45 s podían volverse minutos. En el reloj es un WakeLock parcial
// con tope (DespertadorWakeLock); en los tests, un doble.
interface Despertador {
    fun mantener(maxMs: Long)
    fun soltar()
}

sealed interface EstadoAlerta {
    data object Vigilando : EstadoAlerta
    data class Preguntando(val impacto: Instant, val venceEn: Instant) : EstadoAlerta
}

// La cuenta regresiva "¿Estás bien?" (Fase 6R.3b). Al detectar una caída
// pregunta; la persona responde, o vence el plazo:
// - "Estoy bien": se descarta y NO sale nada del reloj (una falsa alarma no le
//   llega a nadie);
// - "Necesito ayuda": se avisa enseguida;
// - sin respuesta en `cuentaRegresivaMs` (45 s, calibrable): se avisa.
// Una detección durante la cuenta se ignora (es la misma caída o sus rebotes).
class ControladorAlerta(
    private val scope: CoroutineScope,
    private val enviador: EnviadorCaida,
    private val contadores: Contadores,
    private val generarId: () -> String,
    private val ahora: () -> Instant,
    private val despertador: Despertador,
    val cuentaRegresivaMs: Long = CUENTA_REGRESIVA_MS,
    private val reintentos: Int = 3,
    private val esperaReintentoMs: Long = 5_000,
) {
    private val _estado = MutableStateFlow<EstadoAlerta>(EstadoAlerta.Vigilando)
    val estado: StateFlow<EstadoAlerta> = _estado.asStateFlow()
    private var cuenta: Job? = null

    // Devuelve false si se ignoró (ya había una pregunta en curso)
    fun alDetectar(impacto: Instant): Boolean {
        if (_estado.value is EstadoAlerta.Preguntando) return false
        contadores.sumar(Contador.DETECCIONES)
        despertador.mantener(DESPIERTO_MAX_MS)
        _estado.value = EstadoAlerta.Preguntando(impacto, ahora().plusMillis(cuentaRegresivaMs))
        cuenta = scope.launch {
            delay(cuentaRegresivaMs)
            resolver(Contador.SIN_RESPUESTA, avisar = true)
        }
        return true
    }

    fun estoyBien() = resolver(Contador.DESCARTES, avisar = false)

    fun necesitoAyuda() = resolver(Contador.AYUDA, avisar = true)

    private fun resolver(contador: Contador, avisar: Boolean) {
        val pregunta = _estado.value as? EstadoAlerta.Preguntando ?: return
        if (contador != Contador.SIN_RESPUESTA) cuenta?.cancel()
        cuenta = null
        _estado.value = EstadoAlerta.Vigilando
        contadores.sumar(contador)
        if (avisar) {
            val evento = EventoCaida(generarId(), pregunta.impacto)
            scope.launch {
                try {
                    enviarConReintentos(evento)
                } finally {
                    despertador.soltar() // también si se agotaron los reintentos
                }
            }
        } else {
            despertador.soltar()
        }
    }

    // El DataItem se guarda en el reloj; un error acá es raro (Data Layer no
    // disponible). Se reintenta unas veces con el MISMO evento.
    private suspend fun enviarConReintentos(evento: EventoCaida) {
        repeat(reintentos) { intento ->
            try {
                enviador.enviar(evento)
                return
            } catch (e: Exception) {
                if (intento < reintentos - 1) delay(esperaReintentoMs)
            }
        }
    }

    companion object {
        const val CUENTA_REGRESIVA_MS = 45_000L // calibrable (decisión 6R.3)
        // Tope del WakeLock: cuenta regresiva (45 s) + reintentos de envío (2 × 5 s)
        // entran holgados; si algo se colgara, Android lo suelta solo al tope
        const val DESPIERTO_MAX_MS = 60_000L
    }
}
