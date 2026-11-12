package expo.modules.rvsamsungsalud

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId

class MedicionTest {
  // Forma real de una medición leída en la prueba del 2026-11-12 (A52 + Galaxy Watch 4)
  private val real = MedicionPresion(
    uid = "b9d6d5bb-1be0-448b-87a4-af8e389a55b8",
    sistolica = 113.0f,
    diastolica = 72.0f,
    pulso = 86,
    inicio = Instant.parse("2026-11-12T17:55:49.739Z"),
    appOrigen = Medicion.APP_ORIGEN,
  )

  @Test
  fun `el mapa para JavaScript lleva la presion, el pulso y el instante en UTC`() {
    assertEquals(
      mapOf(
        "uid" to "b9d6d5bb-1be0-448b-87a4-af8e389a55b8",
        "sistolica" to 113.0,
        "diastolica" to 72.0,
        "pulso" to 86,
        "medido_en" to "2026-11-12T17:55:49.739Z",
      ),
      Medicion.aMapa(real),
    )
  }

  @Test
  fun `sin pulso, el mapa lo lleva en null`() {
    assertNull(Medicion.aMapa(real.copy(pulso = null))["pulso"])
  }

  @Test
  fun `solo pasan las mediciones de Samsung Health Monitor`() {
    val aMano = real.copy(uid = "otra", appOrigen = "com.sec.android.app.shealth")
    val sinOrigen = real.copy(uid = "sin", appOrigen = null)
    assertEquals(listOf(real), Medicion.soloDelMonitor(listOf(aMano, real, sinOrigen)))
  }

  @Test
  fun `el desde del filtro se pasa a la hora local del telefono`() {
    // 17:00 UTC son las 14:00 en Buenos Aires (UTC-3, sin horario de verano)
    val desde = Instant.parse("2026-11-12T17:00:00Z")
    assertEquals(LocalDateTime.parse("2026-11-12T14:00:00"), Medicion.desdeLocal(desde, ZoneId.of("America/Argentina/Buenos_Aires")))
    assertEquals(LocalDateTime.parse("2026-11-12T17:00:00"), Medicion.desdeLocal(desde, ZoneId.of("UTC")))
  }

  @Test
  fun `cada codigo de error del SDK tiene su estado`() {
    assertEquals(Medicion.NO_INSTALADO, Medicion.estadoPorCodigo(3000))
    assertEquals(Medicion.ACTUALIZAR, Medicion.estadoPorCodigo(3001))
    assertEquals(Medicion.DESHABILITADO, Medicion.estadoPorCodigo(3002))
    assertEquals(Medicion.SIN_INICIALIZAR, Medicion.estadoPorCodigo(3003))
    assertEquals(Medicion.SIN_PERMISO, Medicion.estadoPorCodigo(2000))
    for (codigo in listOf(1002, 2003, 2004)) assertEquals(Medicion.MODO_DESARROLLADOR, Medicion.estadoPorCodigo(codigo))
    assertEquals(Medicion.ERROR, Medicion.estadoPorCodigo(9004))
    assertEquals(Medicion.ERROR, Medicion.estadoPorCodigo(null))
  }
}
