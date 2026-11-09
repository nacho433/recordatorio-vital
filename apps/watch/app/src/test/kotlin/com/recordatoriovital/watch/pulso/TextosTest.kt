package com.recordatoriovital.watch.pulso

import java.time.Instant
import org.junit.Assert.assertFalse
import org.junit.Test

class TextosTest {
    // Regla 7.1: el reloj muestra el dato, nunca lo juzga
    @Test
    fun `ningun texto juzga el valor`() {
        val juicio = Regex("anormal|alto|alta|bajo|baja|peligro|riesgo|normal|taquicard|bradicard|médic", RegexOption.IGNORE_CASE)
        for (texto in Textos.TODOS) assertFalse("\"$texto\" juzga el valor", juicio.containsMatchIn(texto))
    }

    @Test(expected = IllegalArgumentException::class)
    fun `una lectura fuera del rango tecnico no se puede crear`() {
        LecturaPulso.crear("id", 251, Instant.now())
    }
}
