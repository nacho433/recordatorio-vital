package expo.modules.rvalarmas

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

// Despierta con el reloj despertador del sistema: suena, o se calla a los 2 minutos.
class ReceptorAlarma : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra(Programador.EXTRA_ID) ?: return
        when (intent.action) {
            Programador.SONAR -> Acciones.sonar(context, id)
            Programador.APAGAR -> Acciones.sinRespuesta(context, id)
        }
    }
}

// Al encender el teléfono o al actualizar la app, las alarmas del sistema se
// pierden: se vuelven a programar desde lo guardado.
class ReceptorArranque : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            // (no LOCKED_BOOT_COMPLETED: lo guardado está en el almacenamiento que
            // recién se abre cuando la persona desbloquea el teléfono)
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED, "android.intent.action.QUICKBOOT_POWERON",
            -> Acciones.reprogramarTodo(context)
        }
    }
}
