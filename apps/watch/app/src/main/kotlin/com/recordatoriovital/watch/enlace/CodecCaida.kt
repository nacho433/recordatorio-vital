package com.recordatoriovital.watch.enlace

import com.recordatoriovital.watch.caidas.EventoCaida
import java.time.Instant
import java.time.temporal.ChronoUnit

// Formato de una caída en la Wearable Data Layer (contrato con el teléfono,
// fijado en contratos/datalayer/caida-v1.json y verificado por los dos lados).
// Un DataItem por caída, en /rv/caida/<id_origen>: persiste en el reloj y se
// sincroniza al reconectarse (buffer offline). Solo el evento: nunca el
// acelerómetro crudo. detectado_en es el instante del golpe.
object CodecCaida {
    const val PREFIJO = "/rv/caida/"
    const val VERSION = 1

    fun ruta(evento: EventoCaida): String = PREFIJO + evento.idOrigen

    fun aMapa(evento: EventoCaida): Map<String, Any> = mapOf(
        "id_origen" to evento.idOrigen,
        "detectado_en" to evento.detectadoEn.truncatedTo(ChronoUnit.MILLIS).toString(),
        "v" to VERSION,
    )

    fun desdeMapa(mapa: Map<String, Any?>): EventoCaida? = runCatching {
        if (mapa["v"] != VERSION) return null
        EventoCaida(mapa["id_origen"] as String, Instant.parse(mapa["detectado_en"] as String))
    }.getOrNull()
}
