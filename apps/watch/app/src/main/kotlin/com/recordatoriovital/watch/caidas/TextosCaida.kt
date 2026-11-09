package com.recordatoriovital.watch.caidas

// Textos de la detección de caídas, en lenguaje simple. El consentimiento
// declara los límites (decisión 6R.3): no es de grado médico, puede perder
// caídas o dar falsas alarmas, y el botón de ayuda es el respaldo.
object TextosCaida {
    const val TITULO = "Detección de caídas"
    const val CONSENTIMIENTO =
        "Si te caés, el reloj te pregunta si estás bien y, si no respondés, avisa a tus acompañantes. " +
            "Usa el movimiento del reloj, que no sale del reloj: solo se envía el aviso. " +
            "No es un dispositivo médico: puede no detectar una caída, sobre todo si es lenta, " +
            "o avisar sin que te hayas caído. El botón \"Necesito ayuda\" del teléfono sigue siempre disponible. " +
            "Gasta más batería. Podés apagarla cuando quieras."
    const val ACTIVAR = "Activar"
    const val AHORA_NO = "Ahora no"
    const val ACTIVA = "Detección de caídas activa."
    const val APAGAR = "Apagar"
    const val APAGADA = "Detección de caídas apagada."
    const val PREGUNTA = "¿Estás bien?"
    const val PARECE = "Parece que te caíste."
    const val ESTOY_BIEN = "Estoy bien"
    const val NECESITO_AYUDA = "Necesito ayuda"
    const val AVISO_ENVIADO = "Avisamos a tus acompañantes."
    const val NOTIFICACION_SERVICIO = "Detección de caídas activa"
    const val PARA_SUPERVISAR = "Para quien supervisa"
    const val REINICIAR_CONTADORES = "Reiniciar contadores"

    const val SIN_NOTIFICACIONES = "Sin permiso de notificaciones, el reloj no puede preguntarte si estás bien."

    fun cuenta(segundos: Long) = "Si no respondés, avisamos en $segundos s."

    // Para el checklist de dispositivo: el lote de 3 s a 50 Hz son 150 muestras
    fun diagnostico(despierta: Boolean, fifo: Int, muneca: Boolean, pantallaCompleta: Boolean) =
        "Sensor que despierta: ${siNo(despierta)} · FIFO: $fifo muestras (lote: 150) · " +
            "Sensor de muñeca: ${siNo(muneca)} · Pantalla completa: ${siNo(pantallaCompleta)}"

    private fun siNo(valor: Boolean) = if (valor) "sí" else "no"

    fun contadores(c: Map<Contador, Int>) =
        "Detecciones ${c[Contador.DETECCIONES] ?: 0} · Estoy bien ${c[Contador.DESCARTES] ?: 0} · " +
            "Necesito ayuda ${c[Contador.AYUDA] ?: 0} · Sin respuesta ${c[Contador.SIN_RESPUESTA] ?: 0}"

    val TODOS = listOf(
        TITULO, CONSENTIMIENTO, ACTIVAR, AHORA_NO, ACTIVA, APAGAR, APAGADA, PREGUNTA, PARECE, ESTOY_BIEN,
        NECESITO_AYUDA, AVISO_ENVIADO, NOTIFICACION_SERVICIO, PARA_SUPERVISAR, REINICIAR_CONTADORES, cuenta(45),
        contadores(emptyMap()), SIN_NOTIFICACIONES, diagnostico(true, 300, true, false),
    )
}
