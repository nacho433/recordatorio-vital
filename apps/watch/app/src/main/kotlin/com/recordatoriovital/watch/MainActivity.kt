package com.recordatoriovital.watch

import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text
import com.recordatoriovital.watch.caidas.SeccionCaidas
import com.recordatoriovital.watch.presion.SeccionPresion
import com.recordatoriovital.watch.enlace.EnvioDataLayer
import com.recordatoriovital.watch.pulso.ControladorMedicion
import com.recordatoriovital.watch.pulso.MedidorHealthServices
import com.recordatoriovital.watch.pulso.Textos
import java.time.Instant
import java.util.UUID

// Permiso del sensor de pulso en Wear OS 6 (pedido en tiempo de ejecución)
const val PERMISO_PULSO = "android.permission.health.READ_HEART_RATE"

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        // Si figura activa, que de verdad esté vigilando (startForegroundService es idempotente)
        if (com.recordatoriovital.watch.caidas.Grafo.almacen(this).activa) com.recordatoriovital.watch.caidas.ServicioCaidas.iniciar(this)
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                // Lista desplazable: en pantalla redonda no entra todo (el
                // consentimiento de caídas es largo)
                ScalingLazyColumn(modifier = Modifier.padding(horizontal = 12.dp)) {
                    item { PantallaPulso() }
                    // Atajo a Samsung Health Monitor (5b): abre la medición de la presión
                    item { SeccionPresion() }
                    item { SeccionCaidas() }
                }
            }
        }
    }
}

@Composable
fun PantallaPulso() {
    val contexto = LocalContext.current.applicationContext
    val vm: MedicionViewModel = viewModel {
        MedicionViewModel(
            ControladorMedicion(
                medidor = MedidorHealthServices(contexto),
                enviador = EnvioDataLayer(contexto),
                ahora = Instant::now,
                generarId = { UUID.randomUUID().toString() }, // una vez por medición
            ),
        )
    }
    val pantalla by vm.pantalla.collectAsStateWithLifecycle()
    val pedirPermiso = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        vm.permisoRespondido(it)
    }
    LaunchedEffect(Unit) {
        vm.alAbrir(ContextCompat.checkSelfPermission(contexto, PERMISO_PULSO) == PackageManager.PERMISSION_GRANTED)
    }

    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(Textos.TITULO, style = MaterialTheme.typography.titleMedium)
        when (val p = pantalla) {
            Pantalla.Cargando -> Unit
            Pantalla.SinPermiso -> {
                Mensaje(Textos.PEDIR_PERMISO)
                Boton(Textos.PERMITIR) { pedirPermiso.launch(PERMISO_PULSO) }
            }
            Pantalla.PermisoDenegado -> Mensaje(Textos.PERMISO_DENEGADO)
            Pantalla.NoDisponible -> Mensaje(Textos.NO_DISPONIBLE)
            Pantalla.Lista -> {
                Boton(Textos.MEDIR) { vm.medir() }
                if (BuildConfig.DEBUG) Boton(Textos.PRUEBA) { vm.enviarPrueba() }
            }
            Pantalla.Midiendo -> {
                Mensaje(Textos.MIDIENDO)
                Boton(Textos.CANCELAR) { vm.cancelar() }
            }
            is Pantalla.Guardada -> {
                Text(Textos.pulso(p.pulso), style = MaterialTheme.typography.titleLarge)
                Mensaje(Textos.GUARDADA)
                Boton(Textos.MEDIR_OTRA_VEZ) { vm.medir() }
            }
            is Pantalla.Error -> {
                Mensaje(p.mensaje)
                Boton(Textos.MEDIR_OTRA_VEZ) { vm.medir() }
            }
        }
    }
}

@Composable
private fun Mensaje(texto: String) = Text(texto, textAlign = TextAlign.Center)

@Composable
private fun Boton(texto: String, alTocar: () -> Unit) = Button(onClick = alTocar) { Text(texto) }
