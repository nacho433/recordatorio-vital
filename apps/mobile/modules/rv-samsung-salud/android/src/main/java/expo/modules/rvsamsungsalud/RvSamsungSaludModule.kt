package expo.modules.rvsamsungsalud

import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.time.Instant
import java.time.ZoneId

// Puente con Samsung Health (Fase 6R.5b). Delgado: estado, permiso y lectura.
// La conversión y la validación de cada medición se hacen en JavaScript
// (@rv/client, lecturaDesdeSamsung), con tests. PuenteSamsung tiene dos
// versiones: src/conSdk (con el .aar) y src/sinSdk (sin él: responde "sin_sdk").
class RvSamsungSaludModule : Module() {
  private val contexto
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("RvSamsungSalud")

    AsyncFunction("estado") Coroutine { -> PuenteSamsung.estado(contexto) }

    // Abre la pantalla de permiso de Samsung Health (solo lectura de presión)
    AsyncFunction("pedirPermiso") Coroutine { ->
      val actividad = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      PuenteSamsung.pedirPermiso(actividad)
    }

    AsyncFunction("leerPresion") Coroutine { desdeIso: String ->
      PuenteSamsung.leerPresion(contexto, Instant.parse(desdeIso), ZoneId.systemDefault())
        .let(Medicion::soloDelMonitor)
        .map(Medicion::aMapa)
    }
  }
}
