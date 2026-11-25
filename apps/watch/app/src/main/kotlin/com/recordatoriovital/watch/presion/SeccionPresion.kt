package com.recordatoriovital.watch.presion

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text

// Botón "Tomar presión arterial": abre Samsung Health Monitor (ver AtajoPresion.kt)
@Composable
fun SeccionPresion() {
    val contexto = LocalContext.current
    var mensaje by remember { mutableStateOf<String?>(null) }

    Column(
        modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Button(onClick = { mensaje = abrirMedicion(contexto) }) { Text(TextosPresion.BOTON) }
        Text(mensaje ?: TextosPresion.AVISO, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodySmall)
    }
}

// Abre la medición y devuelve el mensaje a mostrar si no se pudo (null si se abrió)
fun abrirMedicion(contexto: Context): String? {
    val pm = contexto.packageManager
    val directa = ACTIVIDAD_PRESION
        ?.let { Intent().setClassName(PAQUETE_SHM, it) }
        ?.takeIf { it.resolveActivity(pm) != null }
    val principal = pm.getLaunchIntentForPackage(PAQUETE_SHM)
    val destino = when (val e = elegirLanzamiento(directa, principal)) {
        is Eleccion.Directa -> e.destino
        is Eleccion.Principal -> e.destino
        Eleccion.NoInstalada -> return TextosPresion.NO_INSTALADA
    }
    return try {
        contexto.startActivity(destino.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        null
    } catch (e: ActivityNotFoundException) {
        TextosPresion.NO_SE_PUDO_ABRIR
    } catch (e: SecurityException) {
        TextosPresion.NO_SE_PUDO_ABRIR
    }
}

// Para la verificación en el reloj: ¿la ve el sistema? (visibilidad de paquetes)
fun shmInstalada(pm: PackageManager): Boolean = pm.getLaunchIntentForPackage(PAQUETE_SHM) != null
