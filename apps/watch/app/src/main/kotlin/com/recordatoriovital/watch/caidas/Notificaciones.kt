package com.recordatoriovital.watch.caidas

import android.app.ActivityOptions
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import com.recordatoriovital.watch.MainActivity

// Notificaciones de la detección de caídas:
// - SERVICIO: el aviso permanente que Android exige al servicio en primer plano;
// - ALERTA: "¿Estás bien?", con vibración. Pide pantalla completa (si Wear OS
//   no la concede, igual se ve como notificación) y trae los dos botones, así
//   la persona puede responder desde la notificación misma.
object Notificaciones {
    const val CANAL_SERVICIO = "deteccion"
    const val CANAL_ALERTA = "alerta_caida"
    const val ID_SERVICIO = 1
    const val ID_ALERTA = 2
    private const val ACCION_BIEN = "com.recordatoriovital.watch.ESTOY_BIEN"
    private const val ACCION_AYUDA = "com.recordatoriovital.watch.NECESITO_AYUDA"

    fun crearCanales(context: Context) {
        val gestor = context.getSystemService(NotificationManager::class.java)
        gestor.createNotificationChannel(
            NotificationChannel(CANAL_SERVICIO, TextosCaida.TITULO, NotificationManager.IMPORTANCE_LOW),
        )
        gestor.createNotificationChannel(
            NotificationChannel(CANAL_ALERTA, TextosCaida.PREGUNTA, NotificationManager.IMPORTANCE_HIGH).apply {
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 600, 300, 600, 300, 600)
            },
        )
    }

    fun servicio(context: Context): Notification =
        Notification.Builder(context, CANAL_SERVICIO)
            .setSmallIcon(android.R.drawable.ic_menu_info_details)
            .setContentTitle(TextosCaida.NOTIFICACION_SERVICIO)
            .setOngoing(true)
            .setContentIntent(abrir(context, MainActivity::class.java, 10))
            .build()

    // Con la pantalla APAGADA, Wear OS 6 bloqueaba la pantalla completa de la alerta
    // ("Background activity launch blocked": la lanza la interfaz de Samsung, que no
    // está visible) y quedaba solo como notificación (línea base del 2026-11-24). Se
    // enciende la pantalla primero y se publica la alerta un instante después, con la
    // interfaz ya visible. La cuenta regresiva y los botones de la notificación
    // funcionan igual aunque la pantalla completa no se abra.
    @Suppress("DEPRECATION") // SCREEN_BRIGHT + ACQUIRE_CAUSES_WAKEUP: la forma de prender la pantalla desde un servicio
    fun mostrarAlerta(context: Context, cuentaRegresivaMs: Long) {
        val energia = context.getSystemService(PowerManager::class.java)
        energia.newWakeLock(
            PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE,
            "rv:alerta-caida",
        ).acquire(15_000L)
        val demora = if (energia.isInteractive) 0L else 600L
        Handler(Looper.getMainLooper()).postDelayed({ publicarAlerta(context, cuentaRegresivaMs) }, demora)
    }

    private fun publicarAlerta(context: Context, cuentaRegresivaMs: Long) {
        val pantalla = abrir(context, AlertaActivity::class.java, 11)
        val alerta = Notification.Builder(context, CANAL_ALERTA)
            .setSmallIcon(android.R.drawable.ic_dialog_alert)
            .setContentTitle(TextosCaida.PREGUNTA)
            .setContentText(TextosCaida.PARECE)
            .setCategory(Notification.CATEGORY_ALARM)
            .setOngoing(true)
            .setFullScreenIntent(pantalla, true)
            .setContentIntent(pantalla)
            .setTimeoutAfter(cuentaRegresivaMs)
            .addAction(Notification.Action.Builder(null, TextosCaida.ESTOY_BIEN, accion(context, ACCION_BIEN, 12)).build())
            .addAction(Notification.Action.Builder(null, TextosCaida.NECESITO_AYUDA, accion(context, ACCION_AYUDA, 13)).build())
            .build()
        context.getSystemService(NotificationManager::class.java).notify(ID_ALERTA, alerta)
    }

    fun quitarAlerta(context: Context) = context.getSystemService(NotificationManager::class.java).cancel(ID_ALERTA)

    // Si Wear OS deja mostrar la alerta a pantalla completa (se verifica en el reloj)
    fun pantallaCompletaPermitida(context: Context): Boolean =
        context.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()

    // El creador del PendingIntent permite abrir la pantalla si la app está visible
    // (Android 15+ exige que lo declare; sin esto, el bloqueo es seguro)
    private fun abrir(context: Context, pantalla: Class<*>, codigo: Int) = PendingIntent.getActivity(
        context, codigo, Intent(context, pantalla).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        ActivityOptions.makeBasic()
            .setPendingIntentCreatorBackgroundActivityStartMode(ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOW_IF_VISIBLE)
            .toBundle(),
    )

    private fun accion(context: Context, accion: String, codigo: Int) = PendingIntent.getBroadcast(
        context, codigo, Intent(context, ReceptorRespuesta::class.java).setAction(accion),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    // Los botones de la notificación
    class ReceptorRespuesta : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val controlador = Grafo.controlador(context)
            when (intent.action) {
                ACCION_BIEN -> controlador.estoyBien()
                ACCION_AYUDA -> controlador.necesitoAyuda()
            }
            quitarAlerta(context)
        }
    }
}
