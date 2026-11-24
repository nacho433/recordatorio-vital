package com.recordatoriovital.watch.caidas

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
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
    fun `caida libre demasiado corta (20 ms, una muestra) - no alerta`() {
        // Calibración 2026-11-24: el mínimo pasó de 100 a 40 ms; 60 ms ya cuenta como caída libre
        val s = Serie().quieto(1_000).caidaLibre(20).impacto().quieto(4_000)
        assertEquals(emptyList<Long>(), detectar(s))
    }

    // --- Calibración en el reloj (2026-11-24) ---------------------------------------
    // Intento 3 de la línea base: caída libre de una sola muestra (20 ms), golpe de
    // 8,9 g y quietud casi perfecta. Antes se perdía; con la vía del golpe muy fuerte, alerta.
    @Test
    fun `golpe muy fuerte sin caida libre medible y quietud - alerta (intento 3 real)`() {
        val s = Serie().quieto(1_000).caidaLibre(20).impacto(8.9).quieto(4_000)
        assertEquals(1, detectar(s).size)
    }

    @Test
    fun `golpe muy fuerte y despues se mueve - no alerta`() {
        val s = Serie().quieto(1_000).impacto(8.9).caminar(4_000)
        assertEquals(emptyList<Long>(), detectar(s))
    }

    @Test
    fun `golpe de 4 g sin caida libre - no alerta (no llega a la via del golpe muy fuerte)`() {
        val s = Serie().quieto(1_000).impacto(4.0).quieto(4_000)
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

    // --- Qué fase rechaza cada escenario -----------------------------------------------
    // Para cada "no alerta" de arriba se afloja el umbral de una fase (o de varias)
    // y se comprueba qué hace falta para que el MISMO escenario pase a alertar. Así
    // los "no alerta" no pasan por casualidad, y queda escrito cuándo los rechaza
    // una sola fase y cuándo varias a la vez. Aflojar una fase:
    //   caída libre: umbral 1,1 g (cualquier tramo cuenta) y duración mínima de 10 ms;
    //   impacto: umbral 1,2 g y ventana de 3 s;
    //   quietud: tolerancia de ±1,0 g y 500 ms de duración.

    private fun aflojar(caidaLibre: Boolean = false, impacto: Boolean = false, quietud: Boolean = false) =
        UmbralesCaida(
            caidaLibreG = if (caidaLibre) 1.1 else UmbralesCaida().caidaLibreG,
            caidaLibreMinMs = if (caidaLibre) 10 else UmbralesCaida().caidaLibreMinMs,
            impactoG = if (impacto) 1.2 else 2.5,
            ventanaImpactoMs = if (impacto) 3_000 else 1_000,
            toleranciaQuietudG = if (quietud) 1.0 else 0.3,
            quietudMs = if (quietud) 500 else 2_000,
        )

    // Una sola fase rechaza el escenario: aflojarla alcanza

    @Test
    fun `la caida libre corta se rechaza por su duracion minima`() {
        val s = Serie().quieto(1_000).caidaLibre(20).impacto().quieto(4_000)
        assertEquals(1, detectar(s, UmbralesCaida(caidaLibreMinMs = 10)).size)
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
    fun `aplaudir (los 10 aplausos del escenario) se rechaza por la falta de caida libre`() {
        val s = Serie().quieto(1_000)
        repeat(10) { s.impacto(3.0).quieto(400) }
        s.quieto(3_000)
        // Con el umbral de caída libre por encima de 1 g, cualquier tramo "cuenta"
        // como caída libre: el mismo aplauso pasa a alertar
        assertEquals(1, detectar(s, aflojar(caidaLibre = true)).size)
    }

    @Test
    fun `la quietud interrumpida se rechaza por la quietud`() {
        val s = Serie().quieto(1_000).caidaLibre(300).impacto().quieto(1_000 + 1_000)
            .durante(300) { 1.6 }
            .quieto(500)
        assertEquals(1, detectar(s, aflojar(quietud = true)).size)
    }

    // Varias fases rechazan el escenario: aflojar una sola no alcanza

    private fun sentarse() = Serie().quieto(1_000)
        .durante(400) { 0.75 }
        .impacto(2.8)
        .durante(1_500) { 1.0 + 0.4 * kotlin.math.sin(it / 80.0) }
        .quieto(3_000)

    @Test
    fun `sentarse de golpe lo rechazan la caida libre y la quietud a la vez`() {
        assertEquals(0, detectar(sentarse(), aflojar(caidaLibre = true)).size)
        assertEquals(0, detectar(sentarse(), aflojar(impacto = true)).size)
        assertEquals(0, detectar(sentarse(), aflojar(quietud = true)).size)
        assertEquals(1, detectar(sentarse(), aflojar(caidaLibre = true, quietud = true)).size)
    }

    private fun desmayo() = Serie().quieto(1_000)
        .durante(3_000) { 1.0 - 0.3 * it / 3_000.0 }
        .durante(800) { 1.3 }
        .quieto(5_000)

    @Test
    fun `el desmayo lento lo rechazan la caida libre y el impacto a la vez`() {
        assertEquals(0, detectar(desmayo(), aflojar(caidaLibre = true)).size)
        assertEquals(0, detectar(desmayo(), aflojar(impacto = true)).size)
        assertEquals(0, detectar(desmayo(), aflojar(quietud = true)).size)
        assertEquals(1, detectar(desmayo(), aflojar(caidaLibre = true, impacto = true)).size)
    }

    @Test
    fun `caminar lo rechazan el impacto y la quietud - con la calibracion sus valles cuentan como caida libre`() {
        // Calibración 2026-11-24: la caminata sintética baja a 0,6 g, que ya cuenta como
        // caída libre (0,6 g / 40 ms). Sigue sin alertar porque no hay golpe de 2,5 g ni
        // quietud: aflojar una sola de esas dos fases no alcanza; las dos juntas, sí.
        val s = { Serie().caminar(20_000) }
        assertEquals(0, detectar(s()).size)
        assertEquals(0, detectar(s(), aflojar(impacto = true)).size)
        assertEquals(0, detectar(s(), aflojar(quietud = true)).size)
        assertTrue(detectar(s(), aflojar(impacto = true, quietud = true)).isNotEmpty())
    }

    @Test
    fun `trotar no alerta ni aflojando las tres fases - su movimiento supera la tolerancia de quietud aflojada`() {
        // Oscila entre 0,3 y 2,1 g: se aparta de 1 g más de lo que tolera la quietud
        // aflojada (±1,0 g). Ninguna fase sola, ni las tres juntas, lo hacen alertar.
        val s = { Serie().trotar(20_000) }
        assertEquals(0, detectar(s(), aflojar(caidaLibre = true)).size)
        assertEquals(0, detectar(s(), aflojar(impacto = true)).size)
        assertEquals(0, detectar(s(), aflojar(quietud = true)).size)
        assertEquals(0, detectar(s(), aflojar(caidaLibre = true, impacto = true, quietud = true)).size)
    }

    @Test
    fun `apoyar el reloj en la mesa no alerta ni aflojando las tres fases - nunca hay un golpe`() {
        // El pico es de 1,1 g: por debajo incluso del impacto aflojado (1,2 g).
        val s = { Serie().quieto(1_000).durante(500) { 1.1 }.quieto(5_000) }
        assertEquals(0, detectar(s(), aflojar(caidaLibre = true)).size)
        assertEquals(0, detectar(s(), aflojar(impacto = true)).size)
        assertEquals(0, detectar(s(), aflojar(quietud = true)).size)
        assertEquals(0, detectar(s(), aflojar(caidaLibre = true, impacto = true, quietud = true)).size)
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
