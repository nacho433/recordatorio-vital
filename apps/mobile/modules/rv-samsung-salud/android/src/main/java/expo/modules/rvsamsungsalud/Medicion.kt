package expo.modules.rvsamsungsalud

import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId

// Lo que el módulo devuelve por cada medición de presión de Samsung Health.
// Sin tipos del SDK: así se testea en la JVM aunque el .aar no esté.
data class MedicionPresion(
  val uid: String,
  val sistolica: Float?,
  val diastolica: Float?,
  val pulso: Int?,
  val inicio: Instant,
  val appOrigen: String?,
)

object Medicion {
  // La app de Samsung que escribe la presión medida con el Galaxy Watch. El
  // dispositivo figura como el TELÉFONO (quien guarda el dato es la app del
  // teléfono), así que se filtra por la app de origen y no por tipo de
  // dispositivo (prueba del 2026-11-12, docs/decision-fase6.md §13).
  const val APP_ORIGEN = "com.samsung.android.shealthmonitor"

  // Estados que ve JavaScript (la pantalla explica cada uno en lenguaje simple)
  const val LISTO = "listo"
  const val SIN_PERMISO = "sin_permiso"
  const val NO_INSTALADO = "no_instalado"
  const val ACTUALIZAR = "actualizar"
  const val DESHABILITADO = "deshabilitado"
  const val SIN_INICIALIZAR = "sin_inicializar"
  const val MODO_DESARROLLADOR = "modo_desarrollador"
  const val SIN_SDK = "sin_sdk"
  const val ERROR = "error"

  // Códigos de com.samsung.android.sdk.health.data.error.ErrorCode (v1.1.0)
  fun estadoPorCodigo(codigo: Int?): String = when (codigo) {
    3000 -> NO_INSTALADO // ERR_PLATFORM_NOT_INSTALLED
    3001 -> ACTUALIZAR // ERR_OLD_VERSION_PLATFORM
    3002 -> DESHABILITADO // ERR_PLATFORM_DISABLED
    3003 -> SIN_INICIALIZAR // ERR_PLATFORM_NOT_INITIALIZED (abrir Samsung Health una vez)
    2000 -> SIN_PERMISO // ERR_NO_USER_PERMISSION
    // La app no está registrada como socia: en el piloto, falta el modo
    // desarrollador de lectura en Samsung Health
    1002, 2003, 2004 -> MODO_DESARROLLADOR // INVALID_CALLER, ACCESS_CONTROL, INVALID_PLATFORM_SIGNATURE
    else -> ERROR
  }

  // El filtro del SDK trabaja con HORA LOCAL. "desde" es un instante (la marca
  // del motor): se pasa a la hora local de la zona del teléfono.
  fun desdeLocal(desde: Instant, zona: ZoneId): LocalDateTime = LocalDateTime.ofInstant(desde, zona)

  // Solo lo que midió el reloj con Samsung Health Monitor (no lo que otra app
  // haya cargado en Samsung Health a mano)
  fun soloDelMonitor(mediciones: List<MedicionPresion>): List<MedicionPresion> =
    mediciones.filter { it.appOrigen == APP_ORIGEN }

  // Para JavaScript. La presión va como Double (Samsung la da como Float); la
  // validación y el redondeo los hace @rv/client (lecturaDesdeSamsung), testeado.
  // medido_en es el instante en UTC (startTime ya es un Instant).
  fun aMapa(m: MedicionPresion): Map<String, Any?> = mapOf(
    "uid" to m.uid,
    "sistolica" to m.sistolica?.toDouble(),
    "diastolica" to m.diastolica?.toDouble(),
    "pulso" to m.pulso,
    "medido_en" to m.inicio.toString(),
  )
}
