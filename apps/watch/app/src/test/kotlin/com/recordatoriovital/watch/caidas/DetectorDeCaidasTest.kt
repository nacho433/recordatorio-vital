package com.recordatoriovital.watch.caidas

import org.junit.Assert.assertEquals
import org.junit.Test

// Tabla de escenarios sintéticos del detector (Fase 6R.3a). Cada test es una
// fila de la tabla de la tesina: el escenario y si debe alertar.
class DetectorDeCaidasTest {

    // --- Debe alertar ---------------------------------------------------------

    @Test
    fun `caida real - caida libre, golpe y quietud - ALERTA una vez, con el instante del golpe`() {
        val s = Serie().quieto(2_000).caidaLibre(300)
        s.g(1.6)
        val golpe = s.ahora
        s.g(3.5).g(2.0).quieto(4_000)
        assertEquals(listOf(golpe), detectar(s))
    }

    @Test
    fun `dos caidas separadas - ALERTA dos veces (despues de alertar, vuelve a vigilar)`() {
        val s = Serie().quieto(1_000).caidaLibre(300).impacto().quieto(4_000)
            .caminar(5_000).caidaLibre(250).impacto(3.0).quieto(4_000)
        assertEquals(2, detectar(s).size)
    }

    // --- No debe alertar --------------------------------------------------------

    @Test
    fun `sentarse de golpe - golpe sin caida libre previa - no alerta`() {
        val s = Serie().quieto(1_000)
            .durante(400) { 0.75 } // baja un poco, pero nunca "pierde peso" del todo
            .impacto(2.8)
            .durante(1_500) { 1.0 + 0.4 * kotlin.math.sin(it / 80.0) } // se acomoda
            .quieto(3_000)
        assertEquals(emptyList<Long>(), detectar(s))
    }

    @Test
    fun `caminar - picos periodicos de 0,6 a 1,8 g - no alerta`() {
        assertEquals(emptyList<Long>(), detectar(Serie().caminar(20_000)))
    }

    @Test
    fun `trotar - bajones de hasta 0,3 g pero sin golpe fuerte - no alerta`() {
        assertEquals(emptyList<Long>(), detectar(Serie().trotar(20_000)))
    }

    @Test
    fun `aplaudir o golpear la muneca - picos sin caida libre - no alerta`() {
        val s = Serie().quieto(1_000)
        repeat(10) { s.impacto(3.0).quieto(400) }
        s.quieto(3_000)
        assertEquals(emptyList<Long>(), detectar(s))
    }

    @Test
    fun `apoyar el reloj en la mesa con suavidad - no alerta`() {
        val s = Serie().quieto(1_000).durante(500) { 1.1 }.quieto(5_000)
        assertEquals(emptyList<Long>(), detectar(s))
    }

    @Test
    fun `caerse y levantarse enseguida - sin quietud - no alerta (queda el boton de ayuda)`() {
        val s = Serie().quieto(1_000).caidaLibre(300).impacto().quieto(500).caminar(4_000)
        assertEquals(emptyList<Long>(), detectar(s))
    }

    // --- Límites declarados -------------------------------------------------------

    @Test
    fun `LIMITE - desmayo lento o deslizamiento, sin caida libre ni golpe - NO se detecta`() {
        val s = Serie().quieto(1_000)
            .durante(3_000) { 1.0 - 0.3 * it / 3_000.0 } // se va aflojando, nunca baja de 0,7 g
            .durante(800) { 1.3 } // apoyo blando contra el piso
            .quieto(5_000)
        // Es el límite declarado: el detector apunta a caídas duras; el respaldo es el botón de ayuda
        assertEquals(emptyList<Long>(), detectar(s))
    }

    @Test
    fun `LIMITE - el reloj suelto que se cae al piso tiene el mismo patron - el detector alerta`() {
        val s = Serie().quieto(1_000).caidaLibre(400, g = 0.05).impacto(6.0).quieto(4_000)
        // El detector solo ve aceleración: no sabe si el reloj está puesto.
        // Lo filtra el servicio con el sensor de muñeca (6R.3b).
        assertEquals(1, detectar(s).size)
    }

    // --- Bordes de cada fase --------------------------------------------------------

    @Test
    fun `caida libre demasiado corta (60 ms) - no alerta`() {
        val s = Serie().quieto(1_000).caidaLibre(60).impacto().quieto(4_000)
        assertEquals(emptyList<Long>(), detectar(s))
    }

    @Test
    fun `golpe demasiado tarde (1,5 s despues de la caida libre) - no alerta`() {
        val s = Serie().quieto(1_000).caidaLibre(300).quieto(1_500).impacto().quieto(4_000)
        assertEquals(emptyList<Long>(), detectar(s))
    }

    @Test
    fun `quietud interrumpida a la mitad - no alerta`() {
        val s = Serie().quieto(1_000).caidaLibre(300).impacto().quieto(1_000 + 1_000)
            .durante(300) { 1.6 } // se mueve
            .quieto(500)
        assertEquals(emptyList<Long>(), detectar(s))
    }

    @Test
    fun `la alerta llega al completar la quietud, no antes`() {
        val s = Serie().quieto(1_000).caidaLibre(300).impacto()
        val tras = Serie().quieto(1_000).caidaLibre(300).impacto().quieto(2_900) // 1 s de espera + 1,9 s
        assertEquals(emptyList<Long>(), detectar(tras))
        assertEquals(1, detectar(s.quieto(3_100)).size) // 1 s de espera + 2 s de quietud
    }

    // --- Cada rechazo lo produce la fase que corresponde ------------------------------
    // Si se afloja el umbral de esa fase, el mismo escenario pasa a alertar: así
    // los "no alerta" de arriba no pasan por casualidad.

    @Test
    fun `la caida libre corta se rechaza por su duracion minima`() {
        val s = Serie().quieto(1_000).caidaLibre(60).impacto().quieto(4_000)
        assertEquals(1, detectar(s, UmbralesCaida(caidaLibreMinMs = 40)).size)
    }

    @Test
    fun `el golpe tardio se rechaza por la ventana de impacto`() {
        val s = Serie().quieto(1_000).caidaLibre(300).quieto(1_500).impacto().quieto(4_000)
        assertEquals(1, detectar(s, UmbralesCaida(ventanaImpactoMs = 2_000)).size)
    }

    @Test
    fun `levantarse enseguida se rechaza por la falta de quietud`() {
        val s = Serie().quieto(1_000).caidaLibre(300).impacto().quieto(500).caminar(4_000)
        assertEquals(1, detectar(s, UmbralesCaida(toleranciaQuietudG = 1.0)).size)
    }

    @Test
    fun `aplaudir se rechaza por la falta de caida libre`() {
        val s = Serie().quieto(1_000)
        repeat(3) { s.impacto(3.0).quieto(400) }
        s.quieto(3_000)
        // Con el umbral de caída libre por encima de 1 g, cualquier tramo "cuenta"
        // como caída libre: el mismo aplauso pasa a alertar
        assertEquals(1, detectar(s, UmbralesCaida(caidaLibreG = 1.1, toleranciaQuietudG = 0.3)).size)
    }

    // --- Umbrales calibrables -------------------------------------------------------

    @Test
    fun `los umbrales se calibran - con impacto exigido de 4 g, un golpe de 3,5 g no alerta`() {
        val s = Serie().quieto(1_000).caidaLibre(300).impacto(3.5).quieto(4_000)
        assertEquals(1, detectar(s).size)
        assertEquals(emptyList<Long>(), detectar(s, UmbralesCaida(impactoG = 4.0)))
    }

    @Test
    fun `la magnitud se calcula con los tres ejes`() {
        // 3 g repartidos en los tres ejes: sqrt(3) * sqrt(3) = 3
        val unoPorEje = (kotlin.math.sqrt(3.0) * GRAVEDAD).toFloat()
        assertEquals(3.0, Muestra(0, unoPorEje, unoPorEje, unoPorEje).magnitudG, 1e-4)
    }
}
