package com.recordatoriovital.watch.caidas

import android.content.Context
import com.recordatoriovital.watch.enlace.EnvioCaidaDataLayer
import java.time.Instant
import java.util.UUID
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

// Una sola instancia por proceso: el servicio (que detecta), la notificación
// (con sus botones) y la pantalla "¿Estás bien?" comparten el mismo controlador.
object Grafo {
    private val alcance = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    @Volatile private var almacen: AlmacenCaidas? = null
    @Volatile private var controlador: ControladorAlerta? = null

    fun almacen(context: Context): AlmacenCaidas =
        almacen ?: synchronized(this) { almacen ?: AlmacenCaidas(context.applicationContext).also { almacen = it } }

    fun controlador(context: Context): ControladorAlerta = controlador ?: synchronized(this) {
        controlador ?: ControladorAlerta(
            scope = alcance,
            enviador = EnvioCaidaDataLayer(context.applicationContext),
            contadores = almacen(context),
            generarId = { UUID.randomUUID().toString() },
            ahora = Instant::now,
            despertador = DespertadorWakeLock(context.applicationContext),
        ).also { controlador = it }
    }
}
