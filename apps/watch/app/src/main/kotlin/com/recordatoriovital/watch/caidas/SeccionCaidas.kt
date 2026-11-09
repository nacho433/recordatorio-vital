package com.recordatoriovital.watch.caidas

import android.Manifest
import android.content.pm.PackageManager
import android.hardware.SensorManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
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
import androidx.core.content.ContextCompat
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text

// Sección "Detección de caídas" de la pantalla principal (Fase 6R.3b).
// OPCIONAL, con consentimiento explícito: el texto declara los límites y la
// persona elige "Activar" o "Ahora no"; se puede apagar cuando quiera.
// Abajo, para quien supervisa: los contadores de calibración (solo en el reloj)
// y el diagnóstico del sensor para el checklist.
@Composable
fun SeccionCaidas() {
    val contexto = LocalContext.current
    val almacen = remember { Grafo.almacen(contexto) }
    var activa by remember { mutableStateOf(almacen.activa) }
    var mensaje by remember { mutableStateOf<String?>(null) }
    var contadores by remember { mutableStateOf(almacen.leer()) }

    fun activar() {
        almacen.activa = true
        ServicioCaidas.iniciar(contexto)
        activa = true
        mensaje = null
    }

    // Sin notificaciones no hay cómo preguntar "¿Estás bien?": no se activa
    val pedirNotificaciones = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { concedido ->
        if (concedido) activar() else mensaje = TextosCaida.SIN_NOTIFICACIONES
    }

    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(TextosCaida.TITULO, style = MaterialTheme.typography.titleMedium)
        if (activa) {
            Text(TextosCaida.ACTIVA, textAlign = TextAlign.Center)
            Button(onClick = {
                almacen.activa = false
                ServicioCaidas.detener(contexto)
                activa = false
            }) { Text(TextosCaida.APAGAR) }
        } else {
            Text(TextosCaida.CONSENTIMIENTO, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodySmall)
            Button(onClick = {
                val tiene = ContextCompat.checkSelfPermission(contexto, Manifest.permission.POST_NOTIFICATIONS) ==
                    PackageManager.PERMISSION_GRANTED
                if (tiene) activar() else pedirNotificaciones.launch(Manifest.permission.POST_NOTIFICATIONS)
            }) { Text(TextosCaida.ACTIVAR) }
            Button(onClick = { mensaje = TextosCaida.APAGADA }) { Text(TextosCaida.AHORA_NO) }
        }
        mensaje?.let { Text(it, textAlign = TextAlign.Center) }

        // Para quien supervisa (calibración en el checklist de dispositivo)
        Text(TextosCaida.PARA_SUPERVISAR, style = MaterialTheme.typography.labelSmall)
        Text(TextosCaida.contadores(contadores), textAlign = TextAlign.Center, style = MaterialTheme.typography.bodySmall)
        val sensores = remember { contexto.getSystemService(SensorManager::class.java) }
        val acelerometro = remember { ServicioCaidas.acelerometro(sensores) }
        Text(
            TextosCaida.diagnostico(
                despierta = acelerometro?.isWakeUpSensor == true,
                fifo = acelerometro?.fifoMaxEventCount ?: 0,
                muneca = ServicioCaidas.muneca(sensores) != null,
                pantallaCompleta = Notificaciones.pantallaCompletaPermitida(contexto),
            ),
            textAlign = TextAlign.Center,
            style = MaterialTheme.typography.bodySmall,
        )
        Button(onClick = { almacen.reiniciar(); contadores = almacen.leer() }) { Text(TextosCaida.REINICIAR_CONTADORES) }
    }
}
