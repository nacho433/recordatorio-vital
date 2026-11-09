package expo.modules.rvreloj

import org.json.JSONObject

// Qué hacer con la respuesta de POST /salud/caidas (función pura, testeada).
sealed interface Decision {
    // El servidor la tiene: se borra el DataItem. avisado = el servidor confirma
    // que avisó a los acompañantes (recién ahí la notificación lo dice)
    data class Entregada(val avisado: Boolean) : Decision

    // Rechazo permanente (dato inválido): se borra el DataItem para no insistir,
    // y la notificación lo dice sin rodeos
    data object Rechazada : Decision

    // El token de caídas no sirve (vencido o sin permiso): se reintenta más tarde
    // (la sincronización lo renueva) y queda el respaldo de JavaScript
    data object SinCredencial : Decision

    // Sin red, servidor caído o 503 (caída guardada pero sin aviso): reintento
    data object Reintentar : Decision
}

object DecisionEnvio {
    fun decidir(codigo: Int?, cuerpo: String?): Decision = when (codigo) {
        null -> Decision.Reintentar // sin conexión
        200, 201 -> Decision.Entregada(avisado = estado(cuerpo) in setOf("notificado", "resuelto"))
        400, 404, 422 -> Decision.Rechazada
        401, 403 -> Decision.SinCredencial
        else -> Decision.Reintentar // 503 y demás 5xx: transitorio
    }

    private fun estado(cuerpo: String?): String? = runCatching { JSONObject(cuerpo ?: "").optString("estado") }.getOrNull()
}
