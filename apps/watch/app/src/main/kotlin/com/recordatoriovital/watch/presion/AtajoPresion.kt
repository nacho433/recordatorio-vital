package com.recordatoriovital.watch.presion

// Atajo "Tomar presión arterial" (Fase 5b, V.4, docs/fase-5b-agenda-por-voz.md).
//
// Abre Samsung Health Monitor, la app de Samsung que mide la presión en el reloj
// (función regulada, calibrada con un brazalete). Esta app NO mide la presión:
// solo la abre. El valor sigue el camino que ya existe (6R.5): Samsung Health →
// Samsung Health Data SDK en el teléfono. No hay ningún camino de datos nuevo.
//
// Samsung no documenta un intent público para abrir directamente la medición.
// Por eso se abre la pantalla principal de la app (su intent de lanzamiento) y
// la persona toca "Medir". Si la verificación con adb en el reloj encuentra una
// actividad exportada de la presión, se declara en ACTIVIDAD_PRESION y se usa
// primero, siempre que el sistema la resuelva.

const val PAQUETE_SHM = "com.samsung.android.shealthmonitor"

// Actividad directa de la medición, si Samsung la exporta. Verificado con adb en
// el Galaxy Watch 4 (2026-11-25): la única actividad exportada es
// .ui.activity.MainActivity; la presión solo expone tiles (BpTile, BpWidgetTile)
// y una acción de modo tienda protegida por firma. Por eso queda en null.
val ACTIVIDAD_PRESION: String? = null

sealed interface Eleccion<out T> {
    data class Directa<T>(val destino: T) : Eleccion<T>
    data class Principal<T>(val destino: T) : Eleccion<T>
    data object NoInstalada : Eleccion<Nothing>
}

// Lógica pura: la medición directa si existe; si no, la pantalla principal; si
// tampoco, la app no está instalada (o el sistema no la deja ver).
fun <T> elegirLanzamiento(directa: T?, principal: T?): Eleccion<T> = when {
    directa != null -> Eleccion.Directa(directa)
    principal != null -> Eleccion.Principal(principal)
    else -> Eleccion.NoInstalada
}
