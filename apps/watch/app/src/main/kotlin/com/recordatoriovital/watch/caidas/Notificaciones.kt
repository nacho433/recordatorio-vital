package com.recordatoriovital.watch.caidas

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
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

    fun mostrarAlerta(context: Context, cuentaRegresivaMs: Long) {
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

    private fun abrir(context: Context, pantalla: Class<*>, codigo: Int) = PendingIntent.getActivity(
        context, codigo, Intent(context, pantalla).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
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
