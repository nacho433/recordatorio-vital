package expo.modules.rvreloj

import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

// El teléfono decodifica el DataItem de caída con el MISMO contrato que el reloj
// (contratos/datalayer/caida-v1.json), y conserva detectado_en TAL CUAL
class DecodificadorCaidaTest {
    private val contrato = JSONObject(
        File(System.getProperty("user.dir"), "../../../../../contratos/datalayer/caida-v1.json").readText(),
    )
    private val datos: Map<String, Any?> = contrato.getJSONObject("datos").let { d -> d.keys().asSequence().associateWith { d.get(it) } }

    @Test
    fun `decodifica los datos del contrato`() {
        val esperado = contrato.getJSONObject("caida")
        assertEquals(
            CaidaReloj(esperado.getString("id_origen"), esperado.getString("detectado_en")),
            DecodificadorCaida.decodificar(datos),
        )
    }

    @Test
    fun `detectado_en se conserva TAL CUAL, sin reformatear (idempotencia de los dos caminos)`() {
        // Un ISO válido pero no canónico: si se reformateara, cambiaría el texto
        val raro = "2026-11-09T12:42:07.3180-03:00"
        assertEquals(raro, DecodificadorCaida.decodificar(datos + ("detectado_en" to raro))?.detectadoEn)
    }

    @Test
    fun `lo mal formado no se adivina`() {
        assertNull(DecodificadorCaida.decodificar(datos + ("v" to 2)))
        assertNull(DecodificadorCaida.decodificar(datos + ("id_origen" to "x")))
        assertNull(DecodificadorCaida.decodificar(datos + ("detectado_en" to "ayer")))
        assertNull(DecodificadorCaida.decodificar(datos - "detectado_en"))
    }
}
