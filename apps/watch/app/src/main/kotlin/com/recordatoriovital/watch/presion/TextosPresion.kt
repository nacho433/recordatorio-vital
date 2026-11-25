package com.recordatoriovital.watch.presion

// Textos del atajo a la presión. Regla 7.1: no juzgan ni interpretan nada.
// Regla 7.5: la presión del reloj se registra como medición aproximada, y la
// referencia es el tensiómetro de brazo (el mismo aviso que muestra el teléfono).
object TextosPresion {
    const val BOTON = "Tomar presión arterial"
    const val AVISO = "Se abre Samsung Health Monitor para medir. La medición llega a tu teléfono por Samsung Health. " +
        "Es aproximada; para mayor precisión usá un tensiómetro de brazo."
    const val NO_INSTALADA = "Samsung Health Monitor no está instalado en el reloj."
    const val NO_SE_PUDO_ABRIR = "No se pudo abrir Samsung Health Monitor. Abrilo desde la lista de apps del reloj."

    val TODOS = listOf(BOTON, AVISO, NO_INSTALADA, NO_SE_PUDO_ABRIR)
}
