package com.recordatoriovital.watch.pulso

import java.time.Instant
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.onCompletion
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ControladorMedicionTest {
    private val ahora = Instant.parse("2026-11-08T12:00:00Z")

    private class MedidorFalso(
        private val eventos: List<EventoSensor>,
        private val sigueEsperando: Boolean = false,
        private val disponible: () -> Boolean = { true },
    ) : Medidor {
        var apagado = false
        override suspend fun disponible() = disponible.invoke()
        override fun medir(): Flow<EventoSensor> = flow {
            eventos.forEach { emit(it) }
            if (sigueEsperando) awaitCancellation()
        }.onCompletion { apagado = true }
    }

    private class EnviadorFalso(private val falla: Boolean = false) : Enviador {
        val guardadas = mutableListOf<LecturaPulso>()
        override suspend fun enviar(lectura: LecturaPulso) {
            if (falla) error("Data Layer no disponible")
            guardadas += lectura
        }
    }

    private fun muestras(vararg bpm: Double) = bpm.map { EventoSensor.Muestra(it, confiable = true) }

    private fun controlador(medidor: Medidor, enviador: Enviador, ids: MutableList<String> = mutableListOf()) =
        ControladorMedicion(medidor, enviador, ahora = { ahora }, generarId = { "id-${ids.size + 1}".also { ids += it } })

    @Test
    fun `una medicion guarda UNA lectura con su id, la mediana y el instante, y apaga el sensor`() = runTest {
        val medidor = MedidorFalso(muestras(70.0, 72.0, 74.0, 71.0, 73.0, 99.0), sigueEsperando = true)
        val enviador = EnviadorFalso()
        val ids = mutableListOf<String>()
        val r = controlador(medidor, enviador, ids).medir()
        assertEquals(Resultado.Guardada(LecturaPulso("id-1", 72, ahora)), r)
        assertEquals(listOf(LecturaPulso("id-1", 72, ahora)), enviador.guardadas)
        assertEquals(listOf("id-1"), ids) // el id se generó una sola vez
        assertTrue("el sensor se apaga al tener el valor", medidor.apagado)
    }

    @Test
    fun `reloj fuera de la muneca - avisa en lenguaje simple y no guarda nada`() = runTest {
        val enviador = EnviadorFalso()
        val r = controlador(MedidorFalso(muestras(70.0) + EventoSensor.FueraDeLaMuneca), enviador).medir()
        assertEquals(Resultado.Error(Textos.FUERA_DE_LA_MUNECA), r)
        assertTrue(enviador.guardadas.isEmpty())
    }

    @Test
    fun `sin muestras suficientes dentro del limite - no inventa un valor`() = runTest {
        val medidor = MedidorFalso(muestras(70.0, 71.0), sigueEsperando = true)
        val enviador = EnviadorFalso()
        val r = controlador(medidor, enviador).medir() // el tiempo virtual avanza hasta el límite
        assertEquals(Resultado.Error(Textos.SIN_MEDICION), r)
        assertTrue(enviador.guardadas.isEmpty())
        assertTrue("el sensor se apaga al vencer el límite", medidor.apagado)
    }

    @Test
    fun `si no se puede guardar, lo dice`() = runTest {
        val r = controlador(MedidorFalso(muestras(70.0, 70.0, 70.0, 70.0, 70.0)), EnviadorFalso(falla = true)).medir()
        assertEquals(Resultado.Error(Textos.NO_SE_GUARDO), r)
    }

    @Test
    fun `el pulso de prueba (solo desarrollo) recorre el mismo camino de guardado`() = runTest {
        val enviador = EnviadorFalso()
        val r = controlador(MedidorFalso(emptyList()), enviador).enviarPrueba()
        assertEquals(Resultado.Guardada(LecturaPulso("id-1", ControladorMedicion.PULSO_DE_PRUEBA, ahora)), r)
        assertEquals(1, enviador.guardadas.size)
    }

    @Test
    fun `si Health Services falla al consultar, se trata como no disponible`() = runTest {
        val c = controlador(MedidorFalso(emptyList(), disponible = { error("sin Health Services") }), EnviadorFalso())
        assertEquals(false, c.disponible())
    }
}
