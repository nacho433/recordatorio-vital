package com.recordatoriovital.watch.enlace

import com.recordatoriovital.watch.pulso.LecturaPulso
import java.io.File
import java.time.Instant
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

// El contrato del DataItem de pulso es UN archivo, compartido con el teléfono
// (contratos/datalayer/pulso-v1.json). El teléfono lo verifica del otro lado
// (@rv/client): si alguno cambia el formato sin el otro, falla un test.
class ContratoPulsoTest {
    private val contrato = JSONObject(
        File(System.getProperty("user.dir"), "../../../contratos/datalayer/pulso-v1.json").readText(),
    )
    private val datos = contrato.getJSONObject("datos")
    private val lectura = LecturaPulso(
        datos.getString("id_origen"), datos.getInt("frecuencia_cardiaca"), Instant.parse(datos.getString("medido_en")),
    )

    @Test
    fun `el reloj produce exactamente los datos del contrato`() {
        val esperado = datos.keys().asSequence().associateWith { datos.get(it) }
        assertEquals(esperado, CodecPulso.aMapa(lectura))
    }

    @Test
    fun `y en la ruta del contrato`() {
        assertEquals(contrato.getString("ruta"), CodecPulso.ruta(lectura))
    }
}
