package com.recordatoriovital.watch.presion

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AtajoPresionTest {
    @Test
    fun `con la medicion directa disponible, se usa esa`() {
        assertEquals(Eleccion.Directa("directa"), elegirLanzamiento("directa", "principal"))
    }

    @Test
    fun `sin medicion directa, se abre la pantalla principal de Samsung Health Monitor`() {
        assertEquals(Eleccion.Principal("principal"), elegirLanzamiento(null, "principal"))
    }

    @Test
    fun `sin la app, se avisa que no esta instalada`() {
        assertEquals(Eleccion.NoInstalada, elegirLanzamiento<String>(null, null))
    }

    @Test
    fun `el paquete es el de Samsung Health Monitor, el mismo que filtra el telefono`() {
        // apps/mobile/modules/rv-samsung-salud (6R.5b) filtra las lecturas por este paquete
        assertEquals("com.samsung.android.shealthmonitor", PAQUETE_SHM)
    }

    // Regla 7.1: el reloj no juzga ni interpreta
    @Test
    fun `ningun texto juzga ni interpreta`() {
        val juicio = Regex("anormal|alta|alto|baja|bajo|peligro|riesgo|normal|hipertens|diagn", RegexOption.IGNORE_CASE)
        for (texto in TextosPresion.TODOS) assertFalse("\"$texto\" juzga", juicio.containsMatchIn(texto))
    }

    // Regla 7.5: registro sí, evaluación no; la referencia es el tensiómetro de brazo
    @Test
    fun `el aviso dice que es aproximada y remite al tensiometro de brazo`() {
        assertTrue(TextosPresion.AVISO.contains("aproximada"))
        assertTrue(TextosPresion.AVISO.contains("tensiómetro de brazo"))
    }
}
