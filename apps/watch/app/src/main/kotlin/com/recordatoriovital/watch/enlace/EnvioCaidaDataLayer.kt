package com.recordatoriovital.watch.enlace

import android.content.Context
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import com.recordatoriovital.watch.caidas.EnviadorCaida
import com.recordatoriovital.watch.caidas.EventoCaida
import kotlinx.coroutines.tasks.await

// Guarda la caída como DataItem urgente (formato en CodecCaida). Persiste en el
// reloj aunque el teléfono no esté al alcance y se sincroniza al reconectarse.
// Cómo reacciona el teléfono con la app cerrada es de la 6R.4.
class EnvioCaidaDataLayer(context: Context) : EnviadorCaida {
    private val cliente = Wearable.getDataClient(context)

    override suspend fun enviar(evento: EventoCaida) {
        val pedido = PutDataMapRequest.create(CodecCaida.ruta(evento)).apply {
            for ((clave, valor) in CodecCaida.aMapa(evento)) {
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
