package com.recordatoriovital.watch.enlace

import com.recordatoriovital.watch.pulso.LecturaPulso
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

// Contrato del DataItem con el módulo del teléfono (6R.2b)
class CodecPulsoTest {
    private val lectura = LecturaPulso.crear(
        "4f1c2b0e-8a8f-4a63-9f7e-2b1d3c4e5f60", 72, Instant.parse("2026-11-08T12:30:15.123456789Z"),
    )

    @Test
    fun `un DataItem por lectura, en la ruta con su id_origen`() {
        assertEquals("/rv/pulso/4f1c2b0e-8a8f-4a63-9f7e-2b1d3c4e5f60", CodecPulso.ruta(lectura))
    }

    @Test
    fun `el mapa tiene exactamente los campos acordados, con la hora en milisegundos`() {
        assertEquals(
            mapOf(
                "id_origen" to "4f1c2b0e-8a8f-4a63-9f7e-2b1d3c4e5f60",
                "frecuencia_cardiaca" to 72,
                "medido_en" to "2026-11-08T12:30:15.123Z", // como el ISO de JavaScript
                "v" to 1,
            ),
            CodecPulso.aMapa(lectura),
        )
    }

    @Test
    fun `ida y vuelta sin perder nada`() {
        assertEquals(lectura, CodecPulso.desdeMapa(CodecPulso.aMapa(lectura)))
    }

    @Test
    fun `un mapa de otra version o mal formado no se adivina`() {
        val bien = CodecPulso.aMapa(lectura)
        assertNull(CodecPulso.desdeMapa(bien + ("v" to 2)))
        assertNull(CodecPulso.desdeMapa(bien - "id_origen"))
        assertNull(CodecPulso.desdeMapa(bien + ("frecuencia_cardiaca" to "72")))
        assertNull(CodecPulso.desdeMapa(bien + ("frecuencia_cardiaca" to 400))) // fuera del rango técnico
        assertNull(CodecPulso.desdeMapa(bien + ("medido_en" to "ayer")))
    }
}
