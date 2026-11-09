package expo.modules.rvreloj

import android.content.Context
import android.net.Uri
import androidx.core.app.NotificationCompat
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import com.google.android.gms.wearable.Wearable
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import org.json.JSONObject

// Sube la caída del reloj al servidor CON LA APP CERRADA (Fase 6R.4b, enfoque B):
// HTTP nativo con el token de caídas (alcance limitado, leído del almacenamiento
// seguro). WorkManager: EXPEDITED en el primer intento (sale enseguida), con
// condición de red, y espera creciente solo en los reintentos. Sobrevive a que
// se cierre la app y a un reinicio del teléfono.
//
// El DataItem del reloj es la cola durable: se borra recién cuando el servidor
// la tiene (o la rechaza para siempre). Si este camino no puede (sin token, por
// ejemplo), queda el respaldo de JavaScript al abrir la app, con el MISMO
// detectado_en: la idempotencia del servidor los une en una sola caída.
class EnvioCaidaWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val caida = CaidaReloj(inputData.getString(ID_ORIGEN) ?: return Result.failure(), inputData.getString(DETECTADO_EN) ?: return Result.failure())
        val uri = inputData.getString(URI) ?: return Result.failure()
        val credencial = AlmacenSeguro(applicationContext).leerCredencial()
        val decision = if (credencial == null) Decision.SinCredencial else enviar(credencial, caida)

        if (decision is Decision.Entregada || decision is Decision.Rechazada) {
            runCatching { Wearable.getDataClient(applicationContext).deleteDataItems(Uri.parse(uri)).await() }
            AvisoLocal.mostrar(applicationContext, caida, TextosAviso.final(decision), enCurso = false)
            return if (decision is Decision.Rechazada) Result.failure() else Result.success()
        }
        // Sin red o sin token: se reintenta (con espera creciente) hasta un tope;
        // después queda el respaldo de JavaScript al abrir la app
        if (runAttemptCount + 1 >= MAX_INTENTOS) {
            AvisoLocal.mostrar(applicationContext, caida, TextosAviso.ABRI_LA_APP, enCurso = false)
            return Result.failure()
        }
        AvisoLocal.mostrar(applicationContext, caida, TextosAviso.SIN_RED, enCurso = true)
        return Result.retry()
    }

    // detectado_en va TAL CUAL vino del reloj (texto), nunca la hora de llegada
    private suspend fun enviar(credencial: Credencial, caida: CaidaReloj): Decision = withContext(Dispatchers.IO) {
        try {
            val conexion = (URL(credencial.apiUrl.trimEnd('/') + "/salud/caidas").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 15_000
                readTimeout = 15_000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("Authorization", "Bearer " + credencial.token)
            }
            val cuerpo = JSONObject().put("detectado_en", caida.detectadoEn).put("origen", "automatico").toString()
            conexion.outputStream.use { it.write(cuerpo.toByteArray(Charsets.UTF_8)) }
            val codigo = conexion.responseCode
            val respuesta = (if (codigo < 400) conexion.inputStream else conexion.errorStream)?.bufferedReader()?.use { it.readText() }
            conexion.disconnect()
            DecisionEnvio.decidir(codigo, respuesta)
        } catch (_: java.io.IOException) {
            DecisionEnvio.decidir(null, null) // sin conexión
        }
    }

    // Solo si el sistema lo corre como servicio en primer plano (Android < 12)
    override suspend fun getForegroundInfo(): ForegroundInfo {
        val caida = CaidaReloj(inputData.getString(ID_ORIGEN) ?: "", inputData.getString(DETECTADO_EN) ?: "")
        val aviso = NotificationCompat.Builder(applicationContext, "caida_reloj")
            .setSmallIcon(android.R.drawable.ic_dialog_alert)
            .setContentTitle(TextosAviso.TITULO)
            .setContentText(TextosAviso.ENVIANDO)
            .build()
        return ForegroundInfo(caida.idOrigen.hashCode() + 100, aviso)
    }

    companion object {
        private const val ID_ORIGEN = "id_origen"
        private const val DETECTADO_EN = "detectado_en"
        private const val URI = "uri"
        const val MAX_INTENTOS = 15

        // Un trabajo por caída (si la Data Layer la entrega dos veces, no se duplica)
        fun encolar(context: Context, caida: CaidaReloj, uri: String) {
            val pedido = OneTimeWorkRequestBuilder<EnvioCaidaWorker>()
                .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .setInputData(workDataOf(ID_ORIGEN to caida.idOrigen, DETECTADO_EN to caida.detectadoEn, URI to uri))
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork("caida-" + caida.idOrigen, ExistingWorkPolicy.KEEP, pedido)
        }
    }
}
