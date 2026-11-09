package expo.modules.rvreloj

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class DecisionEnvioTest {
    private fun d(codigo: Int?, estado: String? = null) =
        DecisionEnvio.decidir(codigo, estado?.let { """{"id":"x","estado":"$it"}""" })

    @Test
    fun `201 o 200 (repetida) con aviso confirmado - entregada y avisada`() {
        assertEquals(Decision.Entregada(avisado = true), d(201, "notificado"))
        assertEquals(Decision.Entregada(avisado = true), d(200, "notificado"))
        assertEquals(Decision.Entregada(avisado = true), d(200, "resuelto")) // ya la atendieron
    }

    @Test
    fun `entregada sin aviso confirmado - no se dice que se aviso`() {
        assertEquals(Decision.Entregada(avisado = false), d(201, "detectado"))
        assertEquals(Decision.Entregada(avisado = false), DecisionEnvio.decidir(201, "no es json"))
    }

    @Test
    fun `rechazos permanentes`() {
        for (c in listOf(400, 404, 422)) assertEquals(Decision.Rechazada, d(c))
    }

    @Test
    fun `token vencido o sin permiso - se reintenta (la sincronizacion lo renueva)`() {
        assertEquals(Decision.SinCredencial, d(401))
        assertEquals(Decision.SinCredencial, d(403))
    }

    @Test
    fun `sin red, 503 (guardada sin aviso) o 5xx - reintento`() {
        assertEquals(Decision.Reintentar, d(null))
        assertEquals(Decision.Reintentar, d(503))
        assertEquals(Decision.Reintentar, d(500))
    }

    @Test
    fun `ningun texto anterior a la confirmacion afirma que se aviso`() {
        for (t in TextosAviso.ANTES_DE_CONFIRMAR) assertFalse("\"$t\"", t.contains("Avisamos"))
        assertEquals(TextosAviso.AVISADO, TextosAviso.final(Decision.Entregada(avisado = true)))
        for (dec in listOf(Decision.Entregada(false), Decision.Rechazada, Decision.SinCredencial, Decision.Reintentar)) {
            assertFalse("$dec", TextosAviso.final(dec).contains("Avisamos"))
        }
    }
}
