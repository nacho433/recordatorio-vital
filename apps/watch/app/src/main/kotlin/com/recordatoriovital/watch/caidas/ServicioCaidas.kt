package com.recordatoriovital.watch.caidas

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.IBinder
import android.os.SystemClock
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch

// Servicio en primer plano (tipo `health`) que vigila caídas con la app cerrada
// (Fase 6R.3b). Solo corre si la persona activó la detección (consentimiento).
//
// - Acelerómetro estándar a 50 Hz con LOTE POR HARDWARE (hasta 3 s): el chip de
//   sensores acumula muestras y despierta al procesador por lotes. Se prefiere la
//   versión del sensor que despierta al procesador, para que el lote no se pierda
//   con la pantalla apagada. En el reloj hay que verificar que la latencia quede en
//   pocos segundos y que el FIFO no pierda el pico del golpe.
// - Cada muestra entra al detector con SU marca de tiempo (event.timestamp), no con
//   la llegada del lote: así el lote no distorsiona las ventanas de las fases.
// - Sensor de muñeca: con el reloj sacado no se alerta (separa el reloj suelto que
//   se cae de una caída real).
class ServicioCaidas : Service(), SensorEventListener {
    private val alcance = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val vigilante = VigilanteDeCaidas()
    // Calibración en el reloj (paso 14): resume cada movimiento brusco en el log (tag RV-Caidas)
    private val diagnostico = DiagnosticoCaidas()
    private lateinit var sensores: SensorManager

    override fun onCreate() {
        super.onCreate()
        Notificaciones.crearCanales(this)
        startForeground(Notificaciones.ID_SERVICIO, Notificaciones.servicio(this), ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH)
        sensores = getSystemService(SensorManager::class.java)
        val acelerometro = acelerometro(sensores)
        if (acelerometro == null) { // sin acelerómetro no hay detección posible
            stopSelf()
            return
        }
        sensores.registerListener(this, acelerometro, MUESTREO_US, LOTE_MAX_US)
        muneca(sensores)?.let { sensores.registerListener(this, it, SensorManager.SENSOR_DELAY_NORMAL) }

        // Cuando la persona responde o vence la cuenta, se quita la alerta
        alcance.launch {
            Grafo.controlador(this@ServicioCaidas).estado.drop(1).collect { estado ->
                if (estado is EstadoAlerta.Vigilando) Notificaciones.quitarAlerta(this@ServicioCaidas)
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_STICKY

    override fun onSensorChanged(evento: SensorEvent) {
        when (evento.sensor.type) {
            Sensor.TYPE_LOW_LATENCY_OFFBODY_DETECT -> {
                vigilante.alCambiarMuneca(evento.values[0] >= 1f)
                Log.i(TAG, "muneca=${evento.values[0] >= 1f}")
            }
            Sensor.TYPE_ACCELEROMETER -> {
                val muestra = Muestra(RelojSensor.aMs(evento.timestamp), evento.values[0], evento.values[1], evento.values[2])
                diagnostico.agregar(muestra)?.let { Log.i(TAG, "movimiento brusco: ${it.texto()} muneca=${vigilante.puesto}") }
                val golpe = vigilante.alRecibir(muestra) ?: return
                Log.i(TAG, "caida detectada (muneca=${vigilante.puesto})")
                val instante = RelojSensor.aInstante(golpe, System.currentTimeMillis(), SystemClock.elapsedRealtime())
                val controlador = Grafo.controlador(this)
                if (controlador.alDetectar(instante)) Notificaciones.mostrarAlerta(this, controlador.cuentaRegresivaMs)
            }
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    override fun onDestroy() {
        if (::sensores.isInitialized) sensores.unregisterListener(this)
        alcance.cancel()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        private const val TAG = "RV-Caidas"
        const val MUESTREO_US = 20_000 // 50 Hz
        const val LOTE_MAX_US = 3_000_000 // hasta 3 s por lote

        fun acelerometro(sensores: SensorManager): Sensor? =
            sensores.getDefaultSensor(Sensor.TYPE_ACCELEROMETER, true) ?: sensores.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)

        fun muneca(sensores: SensorManager): Sensor? =
            sensores.getDefaultSensor(Sensor.TYPE_LOW_LATENCY_OFFBODY_DETECT, true)
                ?: sensores.getDefaultSensor(Sensor.TYPE_LOW_LATENCY_OFFBODY_DETECT)

        fun iniciar(context: Context) {
            context.startForegroundService(Intent(context, ServicioCaidas::class.java))
        }

        fun detener(context: Context) {
            context.stopService(Intent(context, ServicioCaidas::class.java))
        }
    }
}
