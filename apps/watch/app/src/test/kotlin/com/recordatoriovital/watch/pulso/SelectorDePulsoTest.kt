package com.recordatoriovital.watch.pulso

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SelectorDePulsoTest {
    private fun elegir(vararg muestras: Pair<Double, Boolean>, necesarias: Int = 5): Int? {
        val selector = SelectorDePulso(necesarias)
        return muestras.map { (bpm, confiable) -> selector.agregar(bpm, confiable) }.lastOrNull { it != null }
    }

    @Test
    fun `con suficientes muestras validas devuelve la mediana`() {
        assertEquals(72, elegir(70.0 to true, 72.0 to true, 75.0 to true, 71.0 to true, 73.0 to true))
    }

    @Test
    fun `un valor aislado por movimiento no mueve la mediana`() {
        assertEquals(72, elegir(71.0 to true, 72.0 to true, 180.0 to true, 72.0 to true, 73.0 to true))
    }

    @Test
    fun `con cantidad par usa el promedio de los dos del medio`() {
        assertEquals(73, elegir(70.0 to true, 72.0 to true, 74.0 to true, 76.0 to true, necesarias = 4))
    }

    @Test
    fun `descarta las muestras poco confiables y las que no se pueden medir`() {
        val selector = SelectorDePulso(3)
        assertNull(selector.agregar(70.0, confiable = false))
        assertNull(selector.agregar(Double.NaN, confiable = true))
        assertNull(selector.agregar(0.0, confiable = true)) // fuera del rango técnico
        assertNull(selector.agregar(300.0, confiable = true))
        assertNull(selector.agregar(70.0, confiable = true))
        assertNull(selector.agregar(72.0, confiable = true))
        assertEquals(72, selector.agregar(74.0, confiable = true)) // recién con 3 válidas
    }

    @Test
    fun `respeta los extremos del rango tecnico, los mismos que el servidor`() {
        assertEquals(RangoPulso.MIN, elegir(20.0 to true, necesarias = 1))
        assertEquals(RangoPulso.MAX, elegir(250.0 to true, necesarias = 1))
        assertNull(elegir(19.0 to true, necesarias = 1))
        assertNull(elegir(251.0 to true, necesarias = 1))
    }
}
