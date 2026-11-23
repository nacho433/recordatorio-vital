package expo.modules.rvalarmas

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build

// Programa la alarma con el reloj despertador del sistema (setAlarmClock): exacta,
// funciona en Doze y muestra el ícono de alarma en la barra de estado.
object Programador {
    const val SONAR = "expo.modules.rvalarmas.SONAR"
    const val APAGAR = "expo.modules.rvalarmas.APAGAR"
    const val EXTRA_ID = "id"

    private fun am(ctx: Context) = ctx.getSystemService(AlarmManager::class.java)

    private fun intento(ctx: Context, accion: String, id: String, flags: Int): PendingIntent? =
        PendingIntent.getBroadcast(
            ctx, 0,
            Intent(ctx, ReceptorAlarma::class.java).setAction(accion)
                .setData(Uri.parse("rvalarma://$accion/$id")).putExtra(EXTRA_ID, id),
            flags or PendingIntent.FLAG_IMMUTABLE,
        )

    private fun exactasPermitidas(ctx: Context) =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am(ctx).canScheduleExactAlarms()

    fun programar(ctx: Context, a: Alarma) {
        val sonar = intento(ctx, SONAR, a.id, PendingIntent.FLAG_UPDATE_CURRENT) ?: return
        if (exactasPermitidas(ctx)) {
            val mostrar = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.let {
                PendingIntent.getActivity(ctx, 0, it, PendingIntent.FLAG_IMMUTABLE)
            }
            am(ctx).setAlarmClock(AlarmManager.AlarmClockInfo(a.cuando, mostrar), sonar)
        } else {
            // Sin el permiso de alarmas exactas, lo mejor posible (puede demorarse)
            am(ctx).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, a.cuando, sonar)
        }
    }

    // Corta el sonido a los DURACION_MS si nadie respondió
    fun programarApagado(ctx: Context, id: String, enMs: Long) {
        val apagar = intento(ctx, APAGAR, id, PendingIntent.FLAG_UPDATE_CURRENT) ?: return
        if (exactasPermitidas(ctx)) am(ctx).setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, enMs, apagar)
        else am(ctx).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, enMs, apagar)
    }

    fun cancelar(ctx: Context, id: String) {
        for (accion in listOf(SONAR, APAGAR)) {
            intento(ctx, accion, id, PendingIntent.FLAG_NO_CREATE)?.let { am(ctx).cancel(it); it.cancel() }
        }
    }
}
