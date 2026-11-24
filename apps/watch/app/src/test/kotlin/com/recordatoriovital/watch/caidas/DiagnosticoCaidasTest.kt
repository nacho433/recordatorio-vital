package com.recordatoriovital.watch.caidas

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// El diagnóstico de calibración resume cada movimiento brusco con la fase que no
// se cumplió, con los mismos umbrales que el detector (no cambia su comportamiento).
class DiagnosticoCaidasTest {
    private fun resumenes(s: Serie): List<DiagnosticoCaidas.Resumen> {
        val d = DiagnosticoCaidas()
        return s.muestras.mapNotNull { d.agregar(it) }
    }

    @Test fun `una caida dura completa las tres fases`() {
        val r = resumenes(Serie().quieto(2_000).caidaLibre(300).impacto(3.5).quieto(4_000)).single()
        assertEquals("ninguna", r.faseQueFalla)
        assertTrue(r.picoG > 3.0)
        assertTrue(r.msBajo05 >= 100)
        assertEquals(20.0, r.dtMedioMs, 0.5) // 50 Hz
    }

    @Test fun `sin caida libre falla la primera fase`() {
        // el cuerpo cae acompañando: la muñeca no baja de 0,5 g
        val r = resumenes(Serie().quieto(2_000).durante(300) { 0.65 }.impacto(3.5).quieto(4_000)).single()
        assertEquals("caida_libre", r.faseQueFalla)
        assertEquals(0L, r.msBajo05)
        assertTrue(r.msBajo07 >= 200)
    }

    @Test fun `golpe amortiguado falla el impacto`() {
        val r = resumenes(Serie().quieto(2_000).caidaLibre(300).impacto(2.2).quieto(4_000)).single()
        assertEquals("impacto", r.faseQueFalla)
    }

    @Test fun `moverse despues del golpe falla la quietud`() {
        val r = resumenes(Serie().quieto(2_000).caidaLibre(300).impacto(3.5).caminar(4_000)).single()
        assertEquals("quietud", r.faseQueFalla)
    }

    @Test fun `estar quieto no genera resumenes`() {
        assertTrue(resumenes(Serie().quieto(10_000)).isEmpty())
        assertNull(DiagnosticoCaidas().agregar(Muestra(0, 0f, 0f, 9.8f)))
    }
}
