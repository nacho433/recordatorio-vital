package com.recordatoriovital.watch.pulso

// Textos de la app del reloj, en lenguaje simple. Regla 7.1: muestran el dato,
// nunca lo juzgan (ni "alto", ni "normal", ni "riesgo"); un test lo verifica.
object Textos {
    const val TITULO = "Mi pulso"
    const val PEDIR_PERMISO = "Para medir tu pulso, el reloj necesita tu permiso."
    const val PERMITIR = "Permitir"
    const val PERMISO_DENEGADO = "Sin permiso no se puede medir. Podés darlo en los ajustes del reloj."
    const val MEDIR = "Medir mi pulso"
    const val MIDIENDO = "Midiendo… quedate quieto."
    const val CANCELAR = "Cancelar"
    const val GUARDADA = "Guardado. Llega al teléfono cuando estén conectados."
    const val MEDIR_OTRA_VEZ = "Medir otra vez"
    const val FUERA_DE_LA_MUNECA = "No se detecta el reloj en la muñeca. Ajustalo y probá de nuevo."
    const val SIN_MEDICION = "No se pudo medir. Quedate quieto y probá de nuevo."
    const val NO_SE_GUARDO = "No se pudo guardar. Probá de nuevo."
    const val NO_DISPONIBLE = "Este reloj no puede medir el pulso."
    const val PRUEBA = "Enviar un pulso de prueba"

    fun pulso(valor: Int) = "Tu pulso: $valor"

    val TODOS = listOf(
        TITULO, PEDIR_PERMISO, PERMITIR, PERMISO_DENEGADO, MEDIR, MIDIENDO, CANCELAR, GUARDADA,
        MEDIR_OTRA_VEZ, FUERA_DE_LA_MUNECA, SIN_MEDICION, NO_SE_GUARDO, NO_DISPONIBLE, PRUEBA, pulso(72),
    )
}
