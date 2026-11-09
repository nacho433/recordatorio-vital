package expo.modules.rvreloj

import java.time.Instant

// Caída que llega del reloj por la Data Layer (/rv/caida/<id_origen>), con el
// formato del contrato contratos/datalayer/caida-v1.json (lo verifican el reloj,
// @rv/client y este módulo).
//
// CRÍTICO (Fase 6R.4): detectadoEn se guarda TAL CUAL vino del reloj, como
// texto, sin reformatear y sin usar la hora de llegada. Los dos caminos de
// entrega (este trabajo nativo y el respaldo de JavaScript) mandan exactamente
// el mismo valor, así la idempotencia del servidor (user_id, detectado_en) los
// une en una sola caída.
data class CaidaReloj(val idOrigen: String, val detectadoEn: String)

object DecodificadorCaida {
    const val PREFIJO = "/rv/caida/"
    private const val VERSION = 1
    private val UUID = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", RegexOption.IGNORE_CASE)

    // null si no es exactamente una caída válida de esta versión (no se adivina)
    fun decodificar(datos: Map<String, Any?>): CaidaReloj? {
        if (datos["v"] != VERSION) return null
        val id = datos["id_origen"] as? String ?: return null
        if (!UUID.matches(id)) return null
        val detectado = datos["detectado_en"] as? String ?: return null
        if (runCatching { Instant.parse(detectado) }.isFailure) return null // se valida, pero no se reformatea
        return CaidaReloj(id, detectado)
    }
}
