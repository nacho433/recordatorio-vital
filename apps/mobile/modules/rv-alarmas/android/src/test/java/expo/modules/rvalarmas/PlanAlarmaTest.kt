package expo.modules.rvalarmas

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// Decisiones de la alarma (docs/fase-3-alarma-nativa.md): suena 2 min, vuelve a
// sonar a los 10 min hasta 3 veces, "Avisame en 10" no gasta sonidos, y la lista de
// la app no corta lo que ya está en curso.
class PlanAlarmaTest {
    private val ahora = 1_800_000_000_000L
    private val min = 60_000L
    private fun toma(id: String, en: Long) = Alarma(id, TipoAlarma.TOMA, "Enalapril 10 mg", en)

    @Test fun `sin respuesta vuelve a sonar a los 10 minutos hasta 3 veces y despues se agota`() {
        var a: Alarma? = toma("t1", ahora)
        val horas = mutableListOf<Long>()
        var t = ahora
        repeat(5) {
            t += PlanAlarma.DURACION_MS
            a = a?.let { PlanAlarma.sinRespuesta(it, t) }
            a?.let { horas += it.cuando; t = it.cuando }
        }
        assertEquals(2, horas.size) // 3 sonidos: el original y 2 reintentos
        assertEquals(ahora + 2 * min + 10 * min, horas[0])
        assertNull(a)
    }

    @Test fun `posponer suma 10 minutos sin gastar un sonido`() {
        val p = PlanAlarma.posponer(toma("t1", ahora).copy(sonidos = 1), ahora + 3 * min)
        assertEquals(ahora + 13 * min, p.cuando)
        assertEquals(1, p.sonidos)
        assertTrue(p.enCurso)
    }

    @Test fun `una alarma recien programada no esta en curso`() {
        assertFalse(toma("t1", ahora).enCurso)
    }

    @Test fun `fusionar agrega las nuevas y quita las que ya no vienen`() {
        val guardadas = listOf(toma("vieja", ahora + 60 * min), toma("sigue", ahora + 30 * min))
        val nuevas = listOf(toma("sigue", ahora + 30 * min), toma("nueva", ahora + 90 * min))
        val f = PlanAlarma.fusionar(guardadas, nuevas, ahora)
        assertEquals(setOf("sigue", "nueva"), f.programar.map { it.id }.toSet())
        assertEquals(listOf("vieja"), f.quitar)
    }

    @Test fun `fusionar no corta una alarma en reintento aunque la app ya no la mande`() {
        val enReintento = toma("t1", ahora - 5 * min).copy(cuando = ahora + 5 * min, sonidos = 1)
        val f = PlanAlarma.fusionar(listOf(enReintento), emptyList(), ahora)
        assertEquals(listOf(enReintento), f.programar)
        assertTrue(f.quitar.isEmpty())
    }

    @Test fun `fusionar conserva una pospuesta en lugar de reiniciarla`() {
        val pospuesta = toma("t1", ahora + 5 * min).copy(cuando = ahora + 15 * min)
        val f = PlanAlarma.fusionar(listOf(pospuesta), listOf(toma("t1", ahora + 5 * min)), ahora)
        assertEquals(ahora + 15 * min, f.programar.single().cuando)
    }

    @Test fun `fusionar ignora una toma pasada que llegue en la lista`() {
        val f = PlanAlarma.fusionar(emptyList(), listOf(toma("t1", ahora - min)), ahora)
        assertTrue(f.programar.isEmpty())
    }

    @Test fun `al arrancar se reprograma lo futuro y suena ya lo vencido reciente`() {
        val futura = toma("f", ahora + 10 * min)
        val reciente = toma("r", ahora - 20 * min)
        val vieja = toma("v", ahora - 2 * 60 * min)
        val r = PlanAlarma.alArrancar(listOf(futura, reciente, vieja), ahora).associateBy { it.id }
        assertEquals(futura, r["f"])
        assertEquals(ahora + 5_000L, r["r"]?.cuando)
        assertNull(r["v"])
    }

    @Test fun `ida y vuelta por JSON`() {
        val a = Alarma("i-1", TipoAlarma.MEDICION, "", ahora, ahora + min, 2)
        assertEquals(a, Alarma.deJson(a.aJson()))
        assertNull(Alarma.deJson("""{"id":"x","tipo":"cita","programada":1,"cuando":1}"""))
        assertNull(Alarma.deJson("no es json"))
    }

    @Test fun `botones y rutas segun el tipo`() {
        assertEquals(listOf(Accion.CONFIRMAR, Accion.POSPONER, Accion.VOZ), TextosAlarma.botones(TipoAlarma.TOMA))
        // la medición no lleva "Ya la tomé": se cumple sola al medir
        assertEquals(listOf(Accion.GUIA, Accion.POSPONER), TextosAlarma.botones(TipoAlarma.MEDICION))
        assertEquals("voz/i-1", TextosAlarma.ruta(Accion.VOZ, "i-1"))
        assertEquals("medir-presion/i-1", TextosAlarma.ruta(Accion.GUIA, "i-1"))
        assertNull(TextosAlarma.ruta(Accion.CONFIRMAR, "i-1"))
        assertEquals("Hora de tu remedio", TextosAlarma.titulo(TipoAlarma.TOMA))
        assertEquals("Enalapril 10 mg", TextosAlarma.cuerpo(toma("t", ahora)))
    }
}
