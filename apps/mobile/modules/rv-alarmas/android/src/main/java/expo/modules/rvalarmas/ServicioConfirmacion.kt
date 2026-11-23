package expo.modules.rvalarmas

import android.content.Context
import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

// "Ya la tomé" con la app cerrada: corre la tarea de JavaScript `rv-confirmar-toma`
// sin interfaz (headless JS de React Native), que llama a motor.confirmar(id, 'toque'):
// cola offline y subida con red, como siempre. Si esta tarea no llega a correr, la
// confirmación igual quedó guardada (AlmacenAlarmas) y el motor la recoge al abrir
// la app o en la sincronización de fondo.
class ServicioConfirmacion : HeadlessJsTaskService() {
    override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
        val id = intent?.getStringExtra(Programador.EXTRA_ID) ?: return null
        val datos = Arguments.createMap().apply { putString("instanciaId", id) }
        return HeadlessJsTaskConfig(TAREA, datos, 30_000L, true)
    }

    companion object {
        const val TAREA = "rv-confirmar-toma"

        fun lanzar(ctx: Context, id: String) {
            runCatching {
                ctx.startService(Intent(ctx, ServicioConfirmacion::class.java).putExtra(Programador.EXTRA_ID, id))
                acquireWakeLockNow(ctx)
            } // si Android no deja iniciarlo, queda la recolección del motor
        }
    }
}
