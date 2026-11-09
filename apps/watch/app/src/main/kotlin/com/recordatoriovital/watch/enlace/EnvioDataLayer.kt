package com.recordatoriovital.watch.enlace

import android.content.Context
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import com.recordatoriovital.watch.pulso.Enviador
import com.recordatoriovital.watch.pulso.LecturaPulso
import kotlinx.coroutines.tasks.await

// Guarda la lectura como DataItem (formato en CodecPulso). putDataItem la
// persiste en el reloj aunque el teléfono no esté al alcance; la Data Layer la
// sincroniza sola cuando se reconectan. Urgente: con conexión, sale enseguida.
class EnvioDataLayer(context: Context) : Enviador {
    private val cliente = Wearable.getDataClient(context)

    override suspend fun enviar(lectura: LecturaPulso) {
        val pedido = PutDataMapRequest.create(CodecPulso.ruta(lectura)).apply {
            for ((clave, valor) in CodecPulso.aMapa(lectura)) {
                when (valor) {
                    is Int -> dataMap.putInt(clave, valor)
                    is String -> dataMap.putString(clave, valor)
                    else -> error("tipo no previsto en el DataItem: $clave")
                }
            }
        }.asPutDataRequest().setUrgent()
        cliente.putDataItem(pedido).await()
    }
}
