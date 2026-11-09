package expo.modules.rvreloj

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

// Aviso LOCAL en el teléfono cuando el reloj detecta una caída (Fase 6R.4b):
// "El reloj detectó una posible caída", el estado del envío y "Llamar a {acompañante}".
//
// DEPENDENCIA DECLARADA: requiere POST_NOTIFICATIONS (en tiempo de ejecución desde
// Android 13). Si está denegado, el aviso local y el botón de llamar NO aparecen,
// pero la caída IGUAL se sube al servidor y los acompañantes reciben el aviso remoto.
object AvisoLocal {
    private const val ID_CANAL = "caida_reloj"

    fun permitido(context: Context): Boolean {
        val permiso = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        return permiso && NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    // Una notificación por caída (se actualiza a medida que cambia el estado)
    fun mostrar(context: Context, caida: CaidaReloj, texto: String, enCurso: Boolean) {
        if (!permitido(context)) return // dependencia declarada: sin permiso, solo el aviso remoto
        crearCanal(context)
        val constructor = NotificationCompat.Builder(context, ID_CANAL)
            .setSmallIcon(android.R.drawable.ic_dialog_alert)
            .setContentTitle(TextosAviso.TITULO)
            .setContentText(texto)
            .setStyle(NotificationCompat.BigTextStyle().bigText(texto))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setOngoing(enCurso)
            .setAutoCancel(!enCurso)
        // Llamar sin datos: abre el marcador con el número (no hace falta permiso de llamada)
        AlmacenSeguro(context).leerAcompanantes().take(2).forEachIndexed { i, acompanante ->
            val llamar = PendingIntent.getActivity(
                context, caida.idOrigen.hashCode() + i,
                Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + acompanante.telefono.filter { it.isDigit() || it == '+' }))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            constructor.addAction(0, TextosAviso.llamar(acompanante.nombre), llamar)
        }
        try {
            NotificationManagerCompat.from(context).notify(caida.idOrigen.hashCode(), constructor.build())
        } catch (_: SecurityException) {
            // El permiso se quitó entre la verificación y el aviso: sigue el aviso remoto
        }
    }

    private fun crearCanal(context: Context) {
        val canal = NotificationChannel(ID_CANAL, TextosAviso.CANAL, NotificationManager.IMPORTANCE_HIGH).apply {
            enableVibration(true)
        }
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(canal)
    }
}
