package expo.modules.rvsamsungsalud

import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import com.samsung.android.sdk.health.data.HealthDataService
import com.samsung.android.sdk.health.data.error.HealthDataException
import com.samsung.android.sdk.health.data.error.ResolvablePlatformException
import com.samsung.android.sdk.health.data.permission.AccessType
import com.samsung.android.sdk.health.data.permission.Permission
import com.samsung.android.sdk.health.data.request.DataType
import com.samsung.android.sdk.health.data.request.DataTypes
import com.samsung.android.sdk.health.data.request.LocalTimeFilter
import com.samsung.android.sdk.health.data.request.Ordering
import java.time.Instant
import java.time.ZoneId

// Versión CON el Samsung Health Data SDK (el .aar está en libs/).
// Minimización: un solo permiso, LECTURA de presión arterial.
internal object PuenteSamsung {
  private const val PAQUETE_SAMSUNG_HEALTH = "com.sec.android.app.shealth"
  private val permisos = setOf(Permission.of(DataTypes.BLOOD_PRESSURE, AccessType.READ))

  private fun instalado(contexto: Context) = try {
    contexto.packageManager.getPackageInfo(PAQUETE_SAMSUNG_HEALTH, 0)
    true
  } catch (_: PackageManager.NameNotFoundException) {
    false
  }

  suspend fun estado(contexto: Context): String {
    if (!instalado(contexto)) return Medicion.NO_INSTALADO
    return try {
      val otorgados = HealthDataService.getStore(contexto).getGrantedPermissions(permisos)
      if (otorgados.containsAll(permisos)) Medicion.LISTO else Medicion.SIN_PERMISO
    } catch (e: HealthDataException) {
      Medicion.estadoPorCodigo(e.errorCode)
    }
  }

  suspend fun pedirPermiso(actividad: Activity): String {
    if (!instalado(actividad)) return Medicion.NO_INSTALADO
    return try {
      val otorgados = HealthDataService.getStore(actividad).requestPermissions(permisos, actividad)
      if (otorgados.containsAll(permisos)) Medicion.LISTO else Medicion.SIN_PERMISO
    } catch (e: ResolvablePlatformException) {
      // Samsung Health sin instalar, viejo o deshabilitado: Samsung ofrece resolverlo
      if (e.hasResolution) e.resolve(actividad)
      Medicion.estadoPorCodigo(e.errorCode)
    } catch (e: HealthDataException) {
      Medicion.estadoPorCodigo(e.errorCode)
    }
  }

  // Todas las mediciones de presión desde "desde" (hora local del teléfono), en
  // orden cronológico y recorriendo todas las páginas. El filtro por app de
  // origen se hace en Medicion.soloDelMonitor (testeado).
  suspend fun leerPresion(contexto: Context, desde: Instant, zona: ZoneId): List<MedicionPresion> {
    val store = HealthDataService.getStore(contexto)
    val resultado = mutableListOf<MedicionPresion>()
    var pagina: String? = null
    do {
      val pedido = DataTypes.BLOOD_PRESSURE.readDataRequestBuilder
        .setLocalTimeFilter(LocalTimeFilter.since(Medicion.desdeLocal(desde, zona)))
        .setOrdering(Ordering.ASC)
        .apply { pagina?.let { setPageToken(it) } }
        .build()
      val respuesta = store.readData(pedido)
      respuesta.dataList.mapTo(resultado) { p ->
        MedicionPresion(
          uid = p.uid,
          sistolica = runCatching { p.getValue(DataType.BloodPressureType.SYSTOLIC) }.getOrNull(),
          diastolica = runCatching { p.getValue(DataType.BloodPressureType.DIASTOLIC) }.getOrNull(),
          pulso = runCatching { p.getValue(DataType.BloodPressureType.PULSE_RATE) }.getOrNull(),
          inicio = p.startTime,
          appOrigen = p.dataSource?.appId,
        )
      }
      pagina = respuesta.pageToken?.takeIf { it.isNotEmpty() }
    } while (pagina != null)
    return resultado
  }
}
