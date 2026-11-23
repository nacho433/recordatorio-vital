package expo.modules.rvalarmas

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat

// La notificación que SUENA: categoría alarma, sonido de alarma (volumen de alarma)
// en bucle (FLAG_INSISTENT) hasta que se responde o se corta a los 2 minutos, y
// pantalla completa sobre el bloqueo (AlarmaActivity). Sin el permiso de pantalla
// completa (Android 14+), suena igual y se ve como notificación (límite declarado).
object NotificacionAlarma {
    private const val CANAL_SONANDO = "rv_alarma_v1"
    private const val CANAL_QUIETA = "rv_alarma_sin_respuesta_v1"

    fun idNotificacion(id: String) = id.hashCode()

    private fun nm(ctx: Context) = ctx.getSystemService(NotificationManager::class.java)

    private fun crearCanales(ctx: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val sonido = RingtoneManager.getActualDefaultRingtoneUri(ctx, RingtoneManager.TYPE_ALARM)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
        val atributos = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        nm(ctx).createNotificationChannel(
            NotificationChannel(CANAL_SONANDO, TextosAlarma.CANAL, NotificationManager.IMPORTANCE_HIGH).apply {
                setSound(sonido, atributos)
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

    fun sonar(ctx: Context, a: Alarma) {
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
            .setContentIntent(pantalla(ctx, a.id, null))
            .setFullScreenIntent(pantalla(ctx, a.id, null), true)
        TextosAlarma.botones(a.tipo).forEach { acc ->
            b.addAction(0, TextosAlarma.texto(acc), pantalla(ctx, a.id, acc))
        }
        val n = b.build().apply { flags = flags or Notification.FLAG_INSISTENT }
        runCatching { nm(ctx).notify(idNotificacion(a.id), n) }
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

    fun quitar(ctx: Context, id: String) = nm(ctx).cancel(idNotificacion(id))

    fun pantallaCompletaPermitida(ctx: Context): Boolean =
        Build.VERSION.SDK_INT < 34 || nm(ctx).canUseFullScreenIntent()
}
