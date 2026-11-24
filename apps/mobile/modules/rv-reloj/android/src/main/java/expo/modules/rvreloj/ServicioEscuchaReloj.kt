package expo.modules.rvreloj

import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService

// Escucha las caídas del reloj CON LA APP CERRADA (Fase 6R.4b): Google Play
// services despierta este servicio cuando cambia un DataItem de /rv/caida/
// (filtro en el AndroidManifest del módulo). No sube nada acá: muestra el aviso
// local (si hay permiso de notificaciones) y encola el trabajo de WorkManager,
// que sube la caída aunque el teléfono esté sin red en este momento.
class ServicioEscuchaReloj : WearableListenerService() {
    override fun onDataChanged(eventos: DataEventBuffer) {
        for (evento in eventos) {
            if (evento.type != DataEvent.TYPE_CHANGED) continue
            val item = evento.dataItem
            if (item.uri.path?.startsWith(DecodificadorCaida.PREFIJO) != true) continue
            val mapa = DataMapItem.fromDataItem(item).dataMap
            val datos = mapa.keySet().associateWith { mapa.get<Any?>(it) }
            val caida = DecodificadorCaida.decodificar(datos)
            if (caida == null) {
                // Mal formado: se descarta (no se adivina) para no insistir con lo mismo
                Wearable.getDataClient(this).deleteDataItems(item.uri)
                continue
            }
            // Sin internet, el envío espera a la red (WorkManager no lo intenta): decir
            // "Enviando…" sugeriría que el aviso está saliendo (línea base, 2026-11-24)
            val texto = if (hayInternet()) TextosAviso.ENVIANDO else TextosAviso.SIN_RED
            AvisoLocal.mostrar(this, caida, texto, enCurso = true)
            EnvioCaidaWorker.encolar(this, caida, item.uri.toString())
        }
    }

    private fun hayInternet(): Boolean {
        val red = getSystemService(android.net.ConnectivityManager::class.java) ?: return false
        val capacidades = red.getNetworkCapabilities(red.activeNetwork) ?: return false
        return capacidades.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            capacidades.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }
}
