package com.recordatoriovital.watch.caidas

import android.content.Context

// Lo que la detección de caídas guarda en el reloj (SharedPreferences privadas):
// si la persona la activó (consentimiento) y los contadores de calibración.
// Nada de esto sale del reloj.
class AlmacenCaidas(context: Context) : Contadores {
    private val prefs = context.getSharedPreferences("caidas", Context.MODE_PRIVATE)

    var activa: Boolean
        get() = prefs.getBoolean("activa", false)
        set(valor) = prefs.edit().putBoolean("activa", valor).apply()

    override fun sumar(contador: Contador) {
        val clave = "contador_${contador.name}"
        prefs.edit().putInt(clave, prefs.getInt(clave, 0) + 1).apply()
    }

    override fun leer(): Map<Contador, Int> = Contador.entries.associateWith { prefs.getInt("contador_${it.name}", 0) }

    override fun reiniciar() {
        prefs.edit().apply { Contador.entries.forEach { remove("contador_${it.name}") } }.apply()
    }
}
