package expo.modules.rvalarmas

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.os.IBinder
import androidx.core.content.ContextCompat

// Reproduce el tono de ALARMA del teléfono en bucle, con el volumen de alarma,
// como el reloj despertador. En el A52 (fila 1 de la línea base, 2026-11-23) el
// sonido de una notificación, aunque fuera de categoría alarma, quedaba mudo en
// modo vibración: la notificación ahora solo vibra y el sonido sale de acá.
// Servicio en primer plano (mediaPlayback) con la misma notificación de la alarma;
// iniciarlo desde la alarma del sistema (setAlarmClock) está permitido.
class ServicioSonido : Service() {
    private var tono: Ringtone? = null
    private var idActual: String? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val id = intent?.getStringExtra(Programador.EXTRA_ID)
        val alarma = id?.let { AlmacenAlarmas(this).leer(it) }
        if (alarma == null) {
            detenerTodo()
            return START_NOT_STICKY
        }
        val notificacion = NotificacionAlarma.construir(this, alarma)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NotificacionAlarma.idNotificacion(alarma.id), notificacion, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        } else {
            startForeground(NotificacionAlarma.idNotificacion(alarma.id), notificacion)
        }
        idActual = alarma.id
        sonar()
        activo = this
        return START_NOT_STICKY
    }

    private fun sonar() {
        tono?.stop()
        val uri = RingtoneManager.getActualDefaultRingtoneUri(this, RingtoneManager.TYPE_ALARM)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
        tono = RingtoneManager.getRingtone(this, uri)?.apply {
            audioAttributes = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) isLooping = true
            play()
        }
    }

    // Se calla la alarma `id` (o cualquiera, si id es null)
    fun detener(id: String?) {
        if (id != null && id != idActual) return
        detenerTodo()
    }

    private fun detenerTodo() {
        tono?.stop()
        tono = null
        idActual = null
        activo = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        tono?.stop()
        if (activo === this) activo = null
        super.onDestroy()
    }

    companion object {
        @Volatile private var activo: ServicioSonido? = null

        // Devuelve false si Android no dejó iniciarlo (queda la notificación con vibración)
        fun iniciar(ctx: Context, id: String): Boolean = runCatching {
            ContextCompat.startForegroundService(ctx, Intent(ctx, ServicioSonido::class.java).putExtra(Programador.EXTRA_ID, id))
        }.isSuccess

        fun detener(id: String?) = activo?.detener(id)
    }
}
