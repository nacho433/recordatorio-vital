package expo.modules.rvalarmas

import android.content.Context
import android.content.Intent

// Lo que pasa en cada momento de la alarma. Lo usan el receptor (sonar, apagar,
// arranque) y la pantalla (las respuestas de la persona).
object Acciones {
    const val CERRAR_PANTALLA = "expo.modules.rvalarmas.CERRAR_PANTALLA"

    fun sonar(ctx: Context, id: String, ahora: Long = System.currentTimeMillis()) {
        val a = AlmacenAlarmas(ctx).leer(id) ?: return // ya respondida o cancelada
        // El sonido de alarma sale del servicio; si Android no lo deja iniciar,
        // queda la notificación con vibración y pantalla completa
        if (!ServicioSonido.iniciar(ctx, id)) NotificacionAlarma.sonar(ctx, a)
        NotificacionAlarma.avisoReloj(ctx, a) // para que vibre en la muñeca
        Programador.programarApagado(ctx, id, ahora + PlanAlarma.DURACION_MS)
    }

    // Pasaron los 2 minutos sin respuesta: se calla y vuelve a sonar más tarde, o
    // queda la notificación quieta si se agotaron los sonidos
    fun sinRespuesta(ctx: Context, id: String, ahora: Long = System.currentTimeMillis()) {
        val almacen = AlmacenAlarmas(ctx)
        val a = almacen.leer(id) ?: return
        cerrarPantalla(ctx)
        ServicioSonido.detener(id)
        NotificacionAlarma.quitar(ctx, id)
        val siguiente = PlanAlarma.sinRespuesta(a, ahora)
        if (siguiente != null) {
            almacen.guardar(siguiente)
            Programador.programar(ctx, siguiente)
        } else {
            almacen.quitar(id)
            NotificacionAlarma.quieta(ctx, a)
        }
    }

    // Respuesta de la persona. Devuelve la ruta de la app a abrir, si corresponde.
    fun responder(ctx: Context, id: String, accion: Accion, ahora: Long = System.currentTimeMillis()): String? {
        val almacen = AlmacenAlarmas(ctx)
        val a = almacen.leer(id)
        Programador.cancelar(ctx, id)
        ServicioSonido.detener(id)
        NotificacionAlarma.quitar(ctx, id)
        when (accion) {
            Accion.CONFIRMAR -> {
                // Primero queda guardada en el teléfono: no se pierde aunque la app
                // esté cerrada y sin red. Después la registra el motor de JavaScript.
                almacen.agregarConfirmacion(id, ahora)
                almacen.quitar(id)
                ServicioConfirmacion.lanzar(ctx, id)
            }
            // Posponer, y también al abrir la voz o la guía: si la persona no
            // termina, la alarma vuelve a sonar. La app la cancela al confirmar o medir.
            Accion.POSPONER, Accion.VOZ, Accion.GUIA -> if (a != null) {
                val pospuesta = PlanAlarma.posponer(a, ahora)
                almacen.guardar(pospuesta)
                Programador.programar(ctx, pospuesta)
            }
        }
        return TextosAlarma.ruta(accion, id)
    }

    // La app responde por su lado (voz, medición, "Ya la tomé" en "Hoy")
    fun cancelar(ctx: Context, id: String) {
        Programador.cancelar(ctx, id)
        ServicioSonido.detener(id)
        NotificacionAlarma.quitar(ctx, id)
        AlmacenAlarmas(ctx).quitar(id)
    }

    fun reprogramarTodo(ctx: Context, ahora: Long = System.currentTimeMillis()) {
        val almacen = AlmacenAlarmas(ctx)
        val vigentes = PlanAlarma.alArrancar(almacen.todas(), ahora)
        val ids = vigentes.map { it.id }.toSet()
        almacen.todas().filter { it.id !in ids }.forEach { almacen.quitar(it.id) }
        vigentes.forEach { almacen.guardar(it); Programador.programar(ctx, it) }
    }

    private fun cerrarPantalla(ctx: Context) =
        ctx.sendBroadcast(Intent(CERRAR_PANTALLA).setPackage(ctx.packageName))
}
