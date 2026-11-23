package expo.modules.rvalarmas

// Decisiones de la alarma, en Kotlin puro y testeadas en la JVM
// (docs/fase-3-alarma-nativa.md, aprobado el 2026-11-23):
// - suena DURACION_MS (2 min); sin respuesta, vuelve a sonar a los REINTENTO_MS
//   (10 min), hasta MAX_SONIDOS (3) en total; después queda una notificación quieta;
// - "Avisame en 10 minutos" la pospone REINTENTO_MS sin gastar un sonido;
// - al reiniciar, se reprograma lo pendiente; lo que debió sonar mientras el
//   teléfono estaba apagado suena enseguida, si no pasó demasiado.
object PlanAlarma {
    const val DURACION_MS = 2 * 60_000L
    const val REINTENTO_MS = 10 * 60_000L
    const val MAX_SONIDOS = 3
    // Una alarma vencida con el teléfono apagado suena al encenderlo solo si es reciente
    const val MARGEN_ARRANQUE_MS = 30 * 60_000L

    // Terminó de sonar sin respuesta: el próximo reintento, o null si se agotaron
    fun sinRespuesta(a: Alarma, ahora: Long): Alarma? {
        val sonidos = a.sonidos + 1
        return if (sonidos < MAX_SONIDOS) a.copy(cuando = ahora + REINTENTO_MS, sonidos = sonidos) else null
    }

    fun posponer(a: Alarma, ahora: Long): Alarma = a.copy(cuando = ahora + REINTENTO_MS)

    // La app manda la lista de tomas y controles FUTUROS sin resolver. Se combina con
    // lo guardado sin pisar lo que ya está en curso (sonando, en reintento o
    // pospuesto): la hora de la toma ya pasó, así que no viene en la lista, y quitarla
    // cortaría los reintentos. Lo en curso se quita solo al responder o al agotarse.
    fun fusionar(guardadas: Collection<Alarma>, nuevas: Collection<Alarma>, ahora: Long): Fusion {
        val porId = guardadas.associateBy { it.id }
        val resultado = mutableMapOf<String, Alarma>()
        for (a in guardadas) if (a.enCurso) resultado[a.id] = a
        for (n in nuevas) {
            if (n.programada <= ahora) continue // la app solo manda futuras; por las dudas
            val previa = porId[n.id]
            resultado[n.id] = if (previa != null && previa.enCurso) previa else n
        }
        val quitar = guardadas.map { it.id }.filter { it !in resultado }
        return Fusion(resultado.values.toList(), quitar)
    }

    // Al encender el teléfono: las futuras igual; las vencidas recientes, ya
    fun alArrancar(lista: Collection<Alarma>, ahora: Long): List<Alarma> =
        lista.mapNotNull { a ->
            when {
                a.cuando > ahora -> a
                ahora - a.cuando <= MARGEN_ARRANQUE_MS -> a.copy(cuando = ahora + 5_000L)
                else -> null
            }
        }

    data class Fusion(val programar: List<Alarma>, val quitar: List<String>)
}
