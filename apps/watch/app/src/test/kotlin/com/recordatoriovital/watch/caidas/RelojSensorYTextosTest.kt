package com.recordatoriovital.watch.caidas

import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RelojSensorYTextosTest {
    @Test
    fun `la marca de la muestra (event timestamp) pasa a hora de pared`() {
        // La muestra se tomó 2,5 s antes de "ahora" (llegó en un lote atrasado)
        val ahoraMs = Instant.parse("2026-11-09T15:42:10Z").toEpochMilli()
        val ahoraDesdeArranque = 1_000_000L
        val muestraMs = RelojSensor.aMs(997_500L * 1_000_000)
        assertEquals(
            Instant.parse("2026-11-09T15:42:07.500Z"),
            RelojSensor.aInstante(muestraMs, ahoraMs, ahoraDesdeArranque),
        )
    }

    @Test
    fun `ningun texto juzga ni diagnostica`() {
        val juicio = Regex("anormal|grave|peligro|riesgo|normal|diagn", RegexOption.IGNORE_CASE)
        for (t in TextosCaida.TODOS) assertFalse("\"$t\"", juicio.containsMatchIn(t))
    }

    @Test
    fun `el consentimiento declara los limites acordados`() {
        val c = TextosCaida.CONSENTIMIENTO
        assertTrue("no es médico", c.contains("No es un dispositivo médico"))
        assertTrue("puede perder caídas", c.contains("puede no detectar una caída"))
        assertTrue("caídas lentas", c.contains("lenta"))
        assertTrue("falsas alarmas", c.contains("avisar sin que te hayas caído"))
        assertTrue("botón de respaldo", c.contains("Necesito ayuda"))
        assertTrue("el movimiento no sale del reloj", c.contains("no sale del reloj"))
        assertTrue("se puede apagar", c.contains("apagarla cuando quieras"))
    }
}
