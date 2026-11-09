package expo.modules.rvreloj

// Textos de la notificación del teléfono cuando el reloj detecta una caída
// (Fase 6R.4b). Regla de Ignacio: NO se afirma que se avisó a los acompañantes
// hasta que el servidor lo confirma; mientras tanto, se dice que se está enviando.
object TextosAviso {
    const val CANAL = "Caídas detectadas por el reloj"
    const val TITULO = "El reloj detectó una posible caída"
    const val ENVIANDO = "Enviando el aviso a tus acompañantes…"
    const val SIN_RED = "Sin conexión: el aviso sale cuando vuelva la red. Si necesitás ayuda ya, llamá."
    const val AVISADO = "Avisamos a tus acompañantes."
    const val REGISTRADA = "La caída quedó registrada."
    const val NO_SE_PUDO = "No pudimos avisar a tus acompañantes. Llamalos o usá el botón \"Necesito ayuda\"."
    const val ABRI_LA_APP = "Todavía no pudimos avisar. Abrí la app con conexión o llamá a tus acompañantes."

    fun llamar(nombre: String) = "Llamar a $nombre"

    // Texto del estado final según la decisión (solo "Avisamos" con confirmación)
    fun final(decision: Decision): String = when (decision) {
        is Decision.Entregada -> if (decision.avisado) AVISADO else REGISTRADA
        Decision.Rechazada -> NO_SE_PUDO
        Decision.SinCredencial, Decision.Reintentar -> ABRI_LA_APP
    }

    // Todos los textos que pueden aparecer ANTES de la confirmación del servidor
    val ANTES_DE_CONFIRMAR = listOf(TITULO, ENVIANDO, SIN_RED, NO_SE_PUDO, ABRI_LA_APP, REGISTRADA)
}
