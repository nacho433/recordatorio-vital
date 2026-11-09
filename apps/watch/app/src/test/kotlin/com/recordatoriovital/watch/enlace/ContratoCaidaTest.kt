package com.recordatoriovital.watch.enlace

import com.recordatoriovital.watch.caidas.EventoCaida
import java.io.File
import java.time.Instant
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

// El contrato del DataItem de caída es UN archivo, compartido con el teléfono
// (contratos/datalayer/caida-v1.json); el teléfono lo verifica en @rv/client.
class ContratoCaidaTest {
    private val contrato = JSONObject(
        File(System.getProperty("user.dir"), "../../../contratos/datalayer/caida-v1.json").readText(),
    )
    private val datos = contrato.getJSONObject("datos")
    private val evento = EventoCaida(datos.getString("id_origen"), Instant.parse(datos.getString("detectado_en")))

    @Test
    fun `el reloj produce exactamente los datos del contrato`() {
        assertEquals(datos.keys().asSequence().associateWith { datos.get(it) }, CodecCaida.aMapa(evento))
    }

    @Test
    fun `y en la ruta del contrato`() {
        assertEquals(contrato.getString("ruta"), CodecCaida.ruta(evento))
    }

    @Test
    fun `solo el evento - sin datos del acelerometro`() {
        assertEquals(setOf("id_origen", "detectado_en", "v"), CodecCaida.aMapa(evento).keys)
    }

    @Test
    fun `ida y vuelta, y la hora en milisegundos como en JavaScript`() {
        val conNanos = EventoCaida("x", Instant.parse("2026-11-09T15:42:07.318999999Z"))
        assertEquals("2026-11-09T15:42:07.318Z", CodecCaida.aMapa(conNanos)["detectado_en"])
        assertEquals(evento, CodecCaida.desdeMapa(CodecCaida.aMapa(evento)))
        assertNull(CodecCaida.desdeMapa(CodecCaida.aMapa(evento) + ("v" to 2)))
    }
}
