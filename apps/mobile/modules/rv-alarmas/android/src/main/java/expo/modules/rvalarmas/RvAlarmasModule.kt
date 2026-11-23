package expo.modules.rvalarmas

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.time.Instant

// Puente con JavaScript (docs/fase-3-alarma-nativa.md). La app le manda la lista de
// tomas y controles futuros en cada sincronización; el teléfono hace el resto.
class RvAlarmasModule : Module() {
    private val contexto
        get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

    override fun definition() = ModuleDefinition {
        Name("RvAlarmas")

        // [{ id, tipo: 'medicacion' | 'medicion_presion', titulo, programadaMs }]
        AsyncFunction("programar") { lista: List<Map<String, Any?>> ->
            val ctx = contexto
            val almacen = AlmacenAlarmas(ctx)
            val nuevas = lista.mapNotNull { m ->
                val id = m["id"] as? String ?: return@mapNotNull null
                val tipo = TipoAlarma.de(m["tipo"] as? String ?: "") ?: return@mapNotNull null
                val ms = (m["programadaMs"] as? Number)?.toLong() ?: return@mapNotNull null
                Alarma(id, tipo, m["titulo"] as? String ?: "", ms)
            }
            val fusion = PlanAlarma.fusionar(almacen.todas(), nuevas, System.currentTimeMillis())
            fusion.quitar.forEach { Acciones.cancelar(ctx, it) }
            fusion.programar.forEach { almacen.guardar(it); Programador.programar(ctx, it) }
            fusion.programar.size
        }

        // La app respondió por su lado (voz, medición, "Ya la tomé" en "Hoy")
        AsyncFunction("cancelar") { id: String -> Acciones.cancelar(contexto, id) }

        AsyncFunction("cancelarTodas") { ->
            val ctx = contexto
            AlmacenAlarmas(ctx).todas().forEach { Acciones.cancelar(ctx, it.id) }
            AlmacenAlarmas(ctx).quitarTodas()
        }

        // "Ya la tomé" desde la alarma que el motor todavía no registró
        AsyncFunction("confirmacionesPendientes") { ->
            AlmacenAlarmas(contexto).confirmaciones().map { (id, en) ->
                mapOf("instanciaId" to id, "confirmadoEn" to Instant.ofEpochMilli(en).toString())
            }
        }
        AsyncFunction("borrarConfirmacion") { id: String -> AlmacenAlarmas(contexto).borrarConfirmacion(id) }

        // Pantalla completa sobre el bloqueo: en Android 14+ se da a mano
        AsyncFunction("pantallaCompletaPermitida") { -> NotificacionAlarma.pantallaCompletaPermitida(contexto) }
        AsyncFunction("abrirAjustePantallaCompleta") { ->
            val ctx = contexto
            val intento = if (android.os.Build.VERSION.SDK_INT >= 34) {
                Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${ctx.packageName}"))
            } else {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${ctx.packageName}"))
            }
            ctx.startActivity(intento.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }
}
