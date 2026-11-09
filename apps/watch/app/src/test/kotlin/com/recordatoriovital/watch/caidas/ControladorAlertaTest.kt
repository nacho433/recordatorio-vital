package com.recordatoriovital.watch.caidas

import java.time.Instant
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class ControladorAlertaTest {
    // El controlador corre en backgroundScope, que advanceUntilIdle() no avanza:
    // se avanza el tiempo virtual más allá de la cuenta regresiva y los reintentos
    private fun TestScope.avanzarTodo() {
        advanceTimeBy(120_000)
        runCurrent()
    }

    private val impacto = Instant.parse("2026-11-09T15:42:07.318Z")

    private class ContadoresEnMemoria : Contadores {
        val valores = mutableMapOf<Contador, Int>()
        override fun sumar(contador: Contador) { valores[contador] = (valores[contador] ?: 0) + 1 }
        override fun leer() = valores.toMap()
        override fun reiniciar() = valores.clear()
    }

    private class EnviadorFalso(var fallas: Int = 0, val demoraMs: Long = 0) : EnviadorCaida {
        val enviados = mutableListOf<EventoCaida>()
        override suspend fun enviar(evento: EventoCaida) {
            if (demoraMs > 0) kotlinx.coroutines.delay(demoraMs)
            if (fallas > 0) { fallas--; error("Data Layer no disponible") }
            enviados += evento
        }
    }

    // Cuenta las referencias tomadas y soltadas (como el WakeLock con conteo)
    private class DespertadorFalso : Despertador {
        var referencias = 0
        var maximoPedido = 0L
        val historial = mutableListOf<String>()
        override fun mantener(maxMs: Long) { referencias++; maximoPedido = maxMs; historial += "mantener" }
        override fun soltar() { referencias--; historial += "soltar" }
        val despierto get() = referencias > 0
    }

    private class Armado(scope: TestScope, val enviador: EnviadorFalso = EnviadorFalso()) {
        val contadores = ContadoresEnMemoria()
        val despertador = DespertadorFalso()
        private var n = 0
        val controlador = ControladorAlerta(
            scope = scope.backgroundScope, enviador = enviador, contadores = contadores,
            generarId = { "caida-${++n}" }, ahora = { Instant.parse("2026-11-09T15:42:10Z") },
            despertador = despertador,
        )
    }

    @Test
    fun `sin respuesta en 45 s - avisa una vez con el instante del golpe`() = runTest {
        val a = Armado(this)
        assertTrue(a.controlador.alDetectar(impacto))
        advanceTimeBy(44_999); runCurrent()
        assertEquals(emptyList<EventoCaida>(), a.enviador.enviados) // todavía no
        advanceTimeBy(1); runCurrent()
        assertEquals(listOf(EventoCaida("caida-1", impacto)), a.enviador.enviados)
        assertEquals(EstadoAlerta.Vigilando, a.controlador.estado.value)
        assertEquals(mapOf(Contador.DETECCIONES to 1, Contador.SIN_RESPUESTA to 1), a.contadores.leer())
    }

    @Test
    fun `la pregunta informa cuando vence`() = runTest {
        val a = Armado(this)
        a.controlador.alDetectar(impacto)
        assertEquals(
            EstadoAlerta.Preguntando(impacto, Instant.parse("2026-11-09T15:42:55Z")),
            a.controlador.estado.value,
        )
    }

    @Test
    fun `Estoy bien - se descarta y NO sale nada del reloj`() = runTest {
        val a = Armado(this)
        a.controlador.alDetectar(impacto)
        advanceTimeBy(10_000)
        a.controlador.estoyBien()
        avanzarTodo()
        assertEquals(emptyList<EventoCaida>(), a.enviador.enviados)
        assertEquals(mapOf(Contador.DETECCIONES to 1, Contador.DESCARTES to 1), a.contadores.leer())
    }

    @Test
    fun `Necesito ayuda - avisa enseguida, sin esperar la cuenta`() = runTest {
        val a = Armado(this)
        a.controlador.alDetectar(impacto)
        advanceTimeBy(3_000)
        a.controlador.necesitoAyuda()
        runCurrent()
        assertEquals(listOf(EventoCaida("caida-1", impacto)), a.enviador.enviados)
        avanzarTodo() // la cuenta cancelada no avisa otra vez
        assertEquals(1, a.enviador.enviados.size)
        assertEquals(mapOf(Contador.DETECCIONES to 1, Contador.AYUDA to 1), a.contadores.leer())
    }

    @Test
    fun `una deteccion durante la cuenta se ignora - un solo aviso y una sola deteccion`() = runTest {
        val a = Armado(this)
        assertTrue(a.controlador.alDetectar(impacto))
        assertFalse(a.controlador.alDetectar(impacto.plusSeconds(2)))
        avanzarTodo()
        assertEquals(1, a.enviador.enviados.size)
        assertEquals(1, a.contadores.leer()[Contador.DETECCIONES])
    }

    @Test
    fun `despues de resolver, una nueva caida vuelve a preguntar`() = runTest {
        val a = Armado(this)
        a.controlador.alDetectar(impacto)
        a.controlador.estoyBien()
        assertTrue(a.controlador.alDetectar(impacto.plusSeconds(60)))
        avanzarTodo()
        assertEquals(listOf(EventoCaida("caida-1", impacto.plusSeconds(60))), a.enviador.enviados)
    }

    @Test
    fun `responder sin pregunta en curso no hace nada`() = runTest {
        val a = Armado(this)
        a.controlador.estoyBien()
        a.controlador.necesitoAyuda()
        avanzarTodo()
        assertEquals(emptyList<EventoCaida>(), a.enviador.enviados)
        assertEquals(emptyMap<Contador, Int>(), a.contadores.leer())
    }

    @Test
    fun `si guardar el aviso falla, se reintenta con el MISMO evento`() = runTest {
        val a = Armado(this, EnviadorFalso(fallas = 2))
        a.controlador.alDetectar(impacto)
        a.controlador.necesitoAyuda()
        avanzarTodo()
        assertEquals(listOf(EventoCaida("caida-1", impacto)), a.enviador.enviados)
    }

    // --- WakeLock: el procesador despierto durante la cuenta y el envío ---------

    @Test
    fun `al detectar se mantiene despierto (con tope de 60 s) y al vencer y enviar se suelta`() = runTest {
        val a = Armado(this)
        a.controlador.alDetectar(impacto)
        assertTrue(a.despertador.despierto)
        assertEquals(60_000L, a.despertador.maximoPedido)
        advanceTimeBy(44_000); runCurrent()
        assertTrue("durante la cuenta sigue despierto", a.despertador.despierto)
        avanzarTodo()
        assertEquals(1, a.enviador.enviados.size)
        assertEquals(listOf("mantener", "soltar"), a.despertador.historial)
    }

    @Test
    fun `Estoy bien suelta enseguida`() = runTest {
        val a = Armado(this)
        a.controlador.alDetectar(impacto)
        a.controlador.estoyBien()
        assertEquals(0, a.despertador.referencias)
    }

    @Test
    fun `si se agotan los reintentos de envio, igual se suelta`() = runTest {
        val a = Armado(this, EnviadorFalso(fallas = 10))
        a.controlador.alDetectar(impacto)
        a.controlador.necesitoAyuda()
        avanzarTodo()
        assertEquals(emptyList<EventoCaida>(), a.enviador.enviados)
        assertEquals(0, a.despertador.referencias)
    }

    @Test
    fun `el envio de una caida no suelta el WakeLock de otra que empezo despues`() = runTest {
        val a = Armado(this, EnviadorFalso(demoraMs = 2_000)) // el envío de A tarda
        a.controlador.alDetectar(impacto)
        a.controlador.necesitoAyuda() // A se envía (tarda 2 s)
        runCurrent()
        assertTrue(a.controlador.alDetectar(impacto.plusSeconds(1))) // B empieza mientras A se envía
        advanceTimeBy(2_500); runCurrent() // A terminó de enviarse
        assertEquals(1, a.enviador.enviados.size)
        assertTrue("B sigue en su cuenta regresiva y necesita el procesador despierto", a.despertador.despierto)
        avanzarTodo()
        assertEquals(0, a.despertador.referencias) // todo balanceado al final
    }

    @Test
    fun `una deteccion ignorada no toma otra referencia`() = runTest {
        val a = Armado(this)
        a.controlador.alDetectar(impacto)
        a.controlador.alDetectar(impacto.plusSeconds(2)) // ignorada
        assertEquals(1, a.despertador.referencias)
        a.controlador.estoyBien()
        assertEquals(0, a.despertador.referencias)
    }

    @Test
    fun `la cuenta regresiva es de 45 s (calibrable)`() {
        assertEquals(45_000L, ControladorAlerta.CUENTA_REGRESIVA_MS)
    }
}
