package expo.modules.rvsamsungsalud

import android.app.Activity
import android.content.Context
import java.time.Instant
import java.time.ZoneId

// Versión SIN el Samsung Health Data SDK: el .aar no está en libs/ (no se
// versiona, D4). La app compila y funciona con la carga manual de presión.
internal object PuenteSamsung {
  @Suppress("UNUSED_PARAMETER")
  suspend fun estado(contexto: Context): String = Medicion.SIN_SDK

  @Suppress("UNUSED_PARAMETER")
  suspend fun pedirPermiso(actividad: Activity): String = Medicion.SIN_SDK

  @Suppress("UNUSED_PARAMETER")
  suspend fun leerPresion(contexto: Context, desde: Instant, zona: ZoneId): List<MedicionPresion> = emptyList()
}
