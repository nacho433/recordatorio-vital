package com.recordatoriovital.watch.caidas

import org.junit.Assert.assertEquals
import org.junit.Test

// El filtro de muñeca es lo que separa el reloj suelto que se cae de una caída real
class VigilanteDeCaidasTest {
    private fun caida() = Serie().quieto(1_000).caidaLibre(400, g = 0.05).impacto(6.0).quieto(4_000).muestras

    private fun correr(vigilante: VigilanteDeCaidas, muestras: List<Muestra>) = muestras.mapNotNull { vigilante.alRecibir(it) }

    @Test
    fun `con el reloj puesto, el patron de caida alerta`() {
        val v = VigilanteDeCaidas().apply { alCambiarMuneca(true) }
        assertEquals(1, correr(v, caida()).size)
    }

    @Test
    fun `el mismo patron con el reloj fuera de la muneca (reloj suelto que se cae) no alerta`() {
        val v = VigilanteDeCaidas().apply { alCambiarMuneca(false) }
        assertEquals(emptyList<Long>(), correr(v, caida()))
    }

    @Test
    fun `sacarse el reloj a mitad del patron lo reinicia - no alerta aunque vuelva a ponerse`() {
        val muestras = caida()
        val mitad = muestras.size / 3 // durante la caída libre o el golpe
        val v = VigilanteDeCaidas().apply { alCambiarMuneca(true) }
        val antes = correr(v, muestras.subList(0, mitad))
        v.alCambiarMuneca(false)
        v.alCambiarMuneca(true)
        val despues = correr(v, muestras.subList(mitad, muestras.size))
        assertEquals(emptyList<Long>(), antes + despues)
    }

    @Test
    fun `LIMITE - sin sensor de muneca no se puede filtrar - el patron alerta`() {
        val v = VigilanteDeCaidas() // puesto = null: el reloj no informó
        assertEquals(1, correr(v, caida()).size)
    }
}
