package com.recordatoriovital.watch.caidas

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.delay

// Pantalla "¿Estás bien?" (Fase 6R.3b): dos botones grandes y la cuenta
// regresiva. Se abre desde la notificación de la alerta (a pantalla completa
// si Wear OS lo permite). Al resolverse la pregunta, se cierra sola.
class AlertaActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setShowWhenLocked(true)
        setTurnScreenOn(true)
        val controlador = Grafo.controlador(this)
        setContent {
            MaterialTheme {
                val estado by controlador.estado.collectAsStateWithLifecycle()
                when (val e = estado) {
                    is EstadoAlerta.Preguntando -> Pregunta(
                        e.venceEn,
                        alEstarBien = { controlador.estoyBien(); Notificaciones.quitarAlerta(this); finish() },
                        alPedirAyuda = { controlador.necesitoAyuda(); Notificaciones.quitarAlerta(this); finish() },
                    )
                    EstadoAlerta.Vigilando -> LaunchedEffect(Unit) { finish() }
                }
            }
        }
    }
}

@Composable
private fun Pregunta(venceEn: Instant, alEstarBien: () -> Unit, alPedirAyuda: () -> Unit) {
    var restante by remember { mutableLongStateOf(segundosHasta(venceEn)) }
    LaunchedEffect(venceEn) {
        while (restante > 0) {
            delay(1_000)
            restante = segundosHasta(venceEn)
        }
    }
    Column(
        modifier = Modifier.fillMaxSize().padding(horizontal = 12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(TextosCaida.PREGUNTA, style = MaterialTheme.typography.titleLarge)
        Text(TextosCaida.PARECE, textAlign = TextAlign.Center)
        Button(onClick = alEstarBien, modifier = Modifier.fillMaxWidth()) { Text(TextosCaida.ESTOY_BIEN) }
        Button(onClick = alPedirAyuda, modifier = Modifier.fillMaxWidth()) { Text(TextosCaida.NECESITO_AYUDA) }
        Text(TextosCaida.cuenta(restante), textAlign = TextAlign.Center, style = MaterialTheme.typography.bodySmall)
    }
}

private fun segundosHasta(instante: Instant) = Duration.between(Instant.now(), instante).seconds.coerceAtLeast(0)
