package expo.modules.rvreloj

import android.net.Uri
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.Wearable
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.time.Instant

// Puente con la Wearable Data Layer y el lado nativo de las caídas.
// - Pulso (6R.2b) y caídas (respaldo de la 6R.4b): lee y borra DataItem, sin
//   interpretarlos (decodificar y validar se hace en JavaScript, testeado).
// - Caídas con la app cerrada (6R.4b): la app le deja el token de caídas y los
//   teléfonos de los acompañantes en el ALMACENAMIENTO SEGURO (AlmacenSeguro,
//   Android Keystore); el envío lo hace ServicioEscuchaReloj + EnvioCaidaWorker.
//
// Requiere que la app del reloj tenga el mismo applicationId y la misma firma
// (apps/watch/README.md), o la Data Layer no los conecta.
class RvRelojModule : Module() {
  private val contexto
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val cliente: DataClient
    get() = Wearable.getDataClient(contexto)

  override fun definition() = ModuleDefinition {
    Name("RvReloj")

    AsyncFunction("pulsosPendientes") { promise: Promise -> pendientes(PREFIJO_PULSO, promise) }
    AsyncFunction("confirmarPulso") { uri: String, promise: Promise -> borrar(uri, promise) }

    // Respaldo de JavaScript al abrir la app (mismo detectado_en del DataItem)
    AsyncFunction("caidasPendientes") { promise: Promise -> pendientes(DecodificadorCaida.PREFIJO, promise) }
    AsyncFunction("confirmarCaida") { uri: String, promise: Promise -> borrar(uri, promise) }

    // Token de caídas: lo deja la sincronización (también la de segundo plano)
    AsyncFunction("guardarCredencial") { token: String, venceEn: String, apiUrl: String ->
      AlmacenSeguro(contexto).guardarCredencial(Credencial(token, Instant.parse(venceEn), apiUrl))
    }
    AsyncFunction("credencialVenceEn") { -> AlmacenSeguro(contexto).venceEn()?.toString() }

    AsyncFunction("guardarAcompanantes") { lista: List<Map<String, String>> ->
      AlmacenSeguro(contexto).guardarAcompanantes(
        lista.mapNotNull { a -> a["telefono"]?.let { Acompanante(a["nombre"] ?: "", it) } },
      )
    }

    // Al cerrar sesión: se borran el token y los teléfonos del almacenamiento seguro
    AsyncFunction("borrarCredencial") { -> AlmacenSeguro(contexto).borrarTodo() }

    // Para la pantalla de estado y el checklist: si el aviso local puede mostrarse
    AsyncFunction("avisoLocalPermitido") { -> AvisoLocal.permitido(contexto) }
  }

  // [{ uri, datos: { clave: valor } }]. Solo valores de texto y enteros.
  private fun pendientes(prefijo: String, promise: Promise) {
    cliente.getDataItems(Uri.parse("wear://*$prefijo"), DataClient.FILTER_PREFIX)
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

  // Borra un DataItem ya guardado: el borrado llega al reloj (así sabe que llegó)
  private fun borrar(uri: String, promise: Promise) {
    cliente.deleteDataItems(Uri.parse(uri))
      .addOnSuccessListener { borrados -> promise.resolve(borrados) }
      .addOnFailureListener { promise.reject("ERR_RELOJ_CONFIRMAR", it.message, it) }
  }

  companion object {
    const val PREFIJO_PULSO = "/rv/pulso/"
  }
}
