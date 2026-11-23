package expo.modules.rvalarmas

// Textos de la alarma (español rioplatense, como la app). Un solo lugar, testeado.
object TextosAlarma {
    const val CANAL = "Alarmas de remedios y de la presión"
    const val CONFIRMAR = "Ya la tomé"
    const val POSPONER = "Avisame en 10 minutos"
    const val VOZ = "Responder con la voz"
    const val GUIA = "Ver cómo prepararme"

    fun titulo(tipo: TipoAlarma): String = when (tipo) {
        TipoAlarma.TOMA -> "Hora de tu remedio"
        TipoAlarma.MEDICION -> "Es hora de tomarte la presión"
    }

    fun cuerpo(a: Alarma): String = when (a.tipo) {
        TipoAlarma.TOMA -> a.titulo
        TipoAlarma.MEDICION -> "Tocá \"$GUIA\" para empezar."
    }

    // La notificación quieta que queda cuando se agotan los sonidos
    fun sinRespuesta(a: Alarma): String = when (a.tipo) {
        TipoAlarma.TOMA -> "Todavía no confirmaste ${a.titulo}."
        TipoAlarma.MEDICION -> "Todavía no te tomaste la presión."
    }

    // Botones según el tipo: la medición no lleva "Ya la tomé" (se cumple sola al medir)
    fun botones(tipo: TipoAlarma): List<Accion> = when (tipo) {
        TipoAlarma.TOMA -> listOf(Accion.CONFIRMAR, Accion.POSPONER, Accion.VOZ)
        TipoAlarma.MEDICION -> listOf(Accion.GUIA, Accion.POSPONER)
    }

    fun texto(accion: Accion): String = when (accion) {
        Accion.CONFIRMAR -> CONFIRMAR
        Accion.POSPONER -> POSPONER
        Accion.VOZ -> VOZ
        Accion.GUIA -> GUIA
    }

    // Ruta de la app que abre cada acción (null: se resuelve sin abrir la app)
    fun ruta(accion: Accion, id: String): String? = when (accion) {
        Accion.VOZ -> "voz/$id"
        Accion.GUIA -> "medir-presion/$id"
        else -> null
    }
}

enum class Accion { CONFIRMAR, POSPONER, VOZ, GUIA }
