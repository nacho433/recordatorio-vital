package expo.modules.rvalarmas

import org.json.JSONObject

// Una alarma de toma o de control de presión (docs/fase-3-alarma-nativa.md).
// Kotlin puro (salvo org.json): se testea en la JVM.
//
// - id: el de la instancia (reminder_instances.id), fijo: reprogramar no duplica.
// - programada: la hora de la toma (no cambia con los reintentos).
// - cuando: la próxima vez que suena (la programada, un reintento o un "Avisame en 10").
// - sonidos: cuántas veces sonó sin respuesta (tope MAX_SONIDOS).
enum class TipoAlarma(val valor: String) {
    TOMA("medicacion"),
    MEDICION("medicion_presion");

    companion object {
        fun de(valor: String): TipoAlarma? = entries.firstOrNull { it.valor == valor }
    }
}

data class Alarma(
    val id: String,
    val tipo: TipoAlarma,
    val titulo: String,
    val programada: Long,
    val cuando: Long = programada,
    val sonidos: Int = 0,
) {
    // Ya sonó o se pospuso: la maneja el teléfono hasta que se responda o se agote
    val enCurso: Boolean get() = sonidos > 0 || cuando != programada

    fun aJson(): String = JSONObject()
        .put("id", id).put("tipo", tipo.valor).put("titulo", titulo)
        .put("programada", programada).put("cuando", cuando).put("sonidos", sonidos)
        .toString()

    companion object {
        fun deJson(texto: String): Alarma? = runCatching {
            val o = JSONObject(texto)
            Alarma(
                id = o.getString("id"),
                tipo = TipoAlarma.de(o.getString("tipo")) ?: return null,
                titulo = o.optString("titulo", ""),
                programada = o.getLong("programada"),
                cuando = o.getLong("cuando"),
                sonidos = o.optInt("sonidos", 0),
            )
        }.getOrNull()
    }
}
