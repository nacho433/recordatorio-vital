package expo.modules.rvalarmas

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat

// La notificación de la alarma: categoría alarma, vibración en bucle
// (FLAG_INSISTENT) hasta que se responde o se corta a los 2 minutos, y pantalla
// completa sobre el bloqueo (AlarmaActivity). El SONIDO no sale de acá: en modo
// vibración Android callaba el sonido de la notificación (A52, 2026-11-23); lo
// reproduce ServicioSonido con el volumen de alarma. Sin el permiso de pantalla
// completa (Android 14+), suena igual y se ve como notificación (límite declarado).
object NotificacionAlarma {
    // v2: sin sonido (lo pone ServicioSonido); v1 se borra
    private const val CANAL_SONANDO = "rv_alarma_v2"
    private const val CANAL_VIEJO = "rv_alarma_v1"
    private const val CANAL_QUIETA = "rv_alarma_sin_respuesta_v1"
    private const val CANAL_RELOJ = "rv_alarma_reloj_v1"

    fun idNotificacion(id: String) = id.hashCode()
    private fun idReloj(id: String) = id.hashCode() xor 0x52454C4A // "RELJ"

    private fun nm(ctx: Context) = ctx.getSystemService(NotificationManager::class.java)

    private fun crearCanales(ctx: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        nm(ctx).deleteNotificationChannel(CANAL_VIEJO)
        nm(ctx).createNotificationChannel(
            NotificationChannel(CANAL_SONANDO, TextosAlarma.CANAL, NotificationManager.IMPORTANCE_HIGH).apply {
                setSound(null, null)
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 800, 400, 800, 400, 800)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            },
        )
        nm(ctx).createNotificationChannel(
            NotificationChannel(CANAL_QUIETA, "Remedios sin confirmar", NotificationManager.IMPORTANCE_DEFAULT).apply {
                setSound(null, null)
            },
        )
        nm(ctx).createNotificationChannel(
            NotificationChannel(CANAL_RELOJ, "Aviso de la alarma en el reloj", NotificationManager.IMPORTANCE_HIGH).apply {
                setSound(null, null)
                enableVibration(true)
            },
        )
    }

    // Abre la pantalla de la alarma; con `accion`, la ejecuta (botones de la notificación)
    fun pantalla(ctx: Context, id: String, accion: Accion?): PendingIntent =
        PendingIntent.getActivity(
            ctx, 0,
            Intent(ctx, AlarmaActivity::class.java)
                .setData(Uri.parse("rvalarma://pantalla/$id/${accion?.name ?: "ver"}"))
                .putExtra(Programador.EXTRA_ID, id)
                .putExtra(AlarmaActivity.EXTRA_ACCION, accion?.name)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

    // Sin el servicio de sonido (Android no dejó iniciarlo): al menos vibra y se ve
    fun sonar(ctx: Context, a: Alarma) {
        runCatching { nm(ctx).notify(idNotificacion(a.id), construir(ctx, a)) }
    }

    fun construir(ctx: Context, a: Alarma): Notification {
        crearCanales(ctx)
        val b = NotificationCompat.Builder(ctx, CANAL_SONANDO)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(TextosAlarma.titulo(a.tipo))
            .setContentText(TextosAlarma.cuerpo(a))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setLocalOnly(true) // al reloj va avisoReloj (las "en curso" no se replican)
            .setContentIntent(pantalla(ctx, a.id, null))
            .setFullScreenIntent(pantalla(ctx, a.id, null), true)
        TextosAlarma.botones(a.tipo).forEach { acc ->
            b.addAction(0, TextosAlarma.texto(acc), pantalla(ctx, a.id, acc))
        }
        return b.build().apply { flags = flags or Notification.FLAG_INSISTENT }
    }

    // Se agotaron los sonidos: queda un recordatorio quieto, con "Ya la tomé"
    fun quieta(ctx: Context, a: Alarma) {
        crearCanales(ctx)
        val b = NotificationCompat.Builder(ctx, CANAL_QUIETA)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(TextosAlarma.titulo(a.tipo))
            .setContentText(TextosAlarma.sinRespuesta(a))
            .setAutoCancel(true)
            .setContentIntent(pantalla(ctx, a.id, null))
        if (a.tipo == TipoAlarma.TOMA) b.addAction(0, TextosAlarma.CONFIRMAR, pantalla(ctx, a.id, Accion.CONFIRMAR))
        runCatching { nm(ctx).notify(idNotificacion(a.id), b.build()) }
    }

    // Wear OS no replica en el reloj las notificaciones EN CURSO, como la de la alarma
    // (A52 + Galaxy Watch, línea base 2026-11-23). Mientras suena, se publica además
    // este aviso normal, que el reloj sí recibe y hace vibrar en la muñeca. Se quita
    // junto con la alarma.
    fun avisoReloj(ctx: Context, a: Alarma) {
        crearCanales(ctx)
        val n = NotificationCompat.Builder(ctx, CANAL_RELOJ)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(TextosAlarma.titulo(a.tipo))
            .setContentText(TextosAlarma.cuerpo(a))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setGroup("rv_alarma_reloj")
            .setContentIntent(pantalla(ctx, a.id, null))
            .build()
        runCatching { nm(ctx).notify(idReloj(a.id), n) }
    }

    fun quitar(ctx: Context, id: String) {
        nm(ctx).cancel(idNotificacion(id))
        nm(ctx).cancel(idReloj(id))
    }

    fun pantallaCompletaPermitida(ctx: Context): Boolean =
        Build.VERSION.SDK_INT < 34 || nm(ctx).canUseFullScreenIntent()
}
