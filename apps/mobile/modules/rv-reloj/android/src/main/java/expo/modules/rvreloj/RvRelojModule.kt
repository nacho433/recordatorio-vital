package expo.modules.rvreloj

import android.net.Uri
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.Wearable
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Puente DELGADO con la Wearable Data Layer: solo lee y borra DataItem. No
// interpreta nada: decodificar, validar y deduplicar se hace en JavaScript
// (@rv/client decodificarPulsoReloj + motor de sync), donde está testeado.
//
// Requiere que la app del reloj tenga el mismo applicationId y la misma firma
// (apps/watch/README.md), o la Data Layer no los conecta.
class RvRelojModule : Module() {
  private val cliente: DataClient
    get() = Wearable.getDataClient(appContext.reactContext ?: throw Exceptions.ReactContextLost())

  override fun definition() = ModuleDefinition {
    Name("RvReloj")

    // DataItem pendientes de /rv/pulso/ (de cualquier reloj vinculado):
    // [{ uri, datos: { clave: valor } }]. Solo valores de texto y enteros.
    AsyncFunction("pulsosPendientes") { promise: Promise ->
      cliente.getDataItems(Uri.parse("wear://*$PREFIJO"), DataClient.FILTER_PREFIX)
        .addOnSuccessListener { buffer ->
          try {
            val items = buffer.map { item ->
              val mapa = DataMapItem.fromDataItem(item).dataMap
              val datos = mapa.keySet().associateWith { clave ->
                when (val valor = mapa.get<Any?>(clave)) {
                  is String, is Int -> valor
                  else -> null // otro tipo: el decodificador lo rechaza
                }
              }
              mapOf("uri" to item.uri.toString(), "datos" to datos)
            }
            promise.resolve(items)
          } finally {
            buffer.release()
          }
        }
        .addOnFailureListener { promise.reject("ERR_RELOJ_LEER", it.message, it) }
    }

    // Confirma un DataItem ya guardado en el teléfono: lo borra, y el borrado
    // se propaga al reloj (así el reloj sabe que llegó)
    AsyncFunction("confirmarPulso") { uri: String, promise: Promise ->
      cliente.deleteDataItems(Uri.parse(uri))
        .addOnSuccessListener { borrados -> promise.resolve(borrados) }
        .addOnFailureListener { promise.reject("ERR_RELOJ_CONFIRMAR", it.message, it) }
    }
  }

  companion object {
    const val PREFIJO = "/rv/pulso/"
  }
}
