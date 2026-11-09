package com.recordatoriovital.watch.enlace

import com.recordatoriovital.watch.pulso.LecturaPulso
import java.time.Instant

// Formato de una lectura de pulso en la Wearable Data Layer (contrato con el
// módulo del teléfono de la 6R.2b). Un DataItem por lectura, en
// /rv/pulso/<id_origen>: persiste en el reloj y se sincroniza solo al
// reconectarse (buffer offline, regla 7.2). El teléfono lo borra cuando ya lo
// guardó, y ese borrado es la confirmación.
object CodecPulso {
    const val PREFIJO = "/rv/pulso/"
    const val VERSION = 1

    fun ruta(lectura: LecturaPulso): String = PREFIJO + lectura.idOrigen

    fun aMapa(lectura: LecturaPulso): Map<String, Any> = mapOf(
        "id_origen" to lectura.idOrigen,
        "frecuencia_cardiaca" to lectura.frecuenciaCardiaca,
        "medido_en" to lectura.medidoEn.toString(),
        "v" to VERSION,
    )

    // Lo inverso (lo usa el teléfono en la 6R.2b; acá, los tests). null si el
    // mapa no es una lectura válida de esta versión: no se adivina.
    fun desdeMapa(mapa: Map<String, Any?>): LecturaPulso? = runCatching {
        if (mapa["v"] != VERSION) return null
        LecturaPulso(
            idOrigen = mapa["id_origen"] as String,
            frecuenciaCardiaca = mapa["frecuencia_cardiaca"] as Int,
            medidoEn = Instant.parse(mapa["medido_en"] as String),
        )
    }.getOrNull()
}
