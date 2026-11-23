package expo.modules.rvalarmas

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

// Lo que la alarma necesita sobrevivir sin la app: las alarmas pendientes (para
// reprogramarlas al reiniciar el teléfono) y las confirmaciones "Ya la tomé" que
// todavía no pasaron al motor de JavaScript. Datos mínimos: id de la instancia,
// nombre del remedio y horas; nada de salud.
class AlmacenAlarmas(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("rv_alarmas", Context.MODE_PRIVATE)

    fun todas(): List<Alarma> = prefs.all.keys.filter { it.startsWith(PREFIJO) }
        .mapNotNull { prefs.getString(it, null)?.let(Alarma::deJson) }

    fun leer(id: String): Alarma? = prefs.getString(PREFIJO + id, null)?.let(Alarma::deJson)

    fun guardar(a: Alarma) = prefs.edit().putString(PREFIJO + a.id, a.aJson()).commit()

    fun quitar(id: String) = prefs.edit().remove(PREFIJO + id).commit()

    fun quitarTodas() {
        val e = prefs.edit()
        prefs.all.keys.filter { it.startsWith(PREFIJO) }.forEach { e.remove(it) }
        e.remove(CONFIRMACIONES).commit()
    }

    // "Ya la tomé" con la app cerrada: queda acá hasta que el motor la registra
    @Synchronized
    fun agregarConfirmacion(id: String, enMs: Long) {
        val lista = confirmaciones().filter { it.first != id } + (id to enMs)
        guardarConfirmaciones(lista)
    }

    fun confirmaciones(): List<Pair<String, Long>> = runCatching {
        val arr = JSONArray(prefs.getString(CONFIRMACIONES, "[]"))
        (0 until arr.length()).map { arr.getJSONObject(it).let { o -> o.getString("id") to o.getLong("en") } }
    }.getOrDefault(emptyList())

    @Synchronized
    fun borrarConfirmacion(id: String) = guardarConfirmaciones(confirmaciones().filter { it.first != id })

    private fun guardarConfirmaciones(lista: List<Pair<String, Long>>) {
        val arr = JSONArray()
        lista.forEach { (id, en) -> arr.put(JSONObject().put("id", id).put("en", en)) }
        prefs.edit().putString(CONFIRMACIONES, arr.toString()).commit()
    }

    private companion object {
        const val PREFIJO = "a:"
        const val CONFIRMACIONES = "confirmaciones"
    }
}
