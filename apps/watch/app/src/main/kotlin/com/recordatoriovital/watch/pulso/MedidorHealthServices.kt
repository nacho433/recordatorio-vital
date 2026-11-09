package com.recordatoriovital.watch.pulso

import android.content.Context
import androidx.health.services.client.HealthServices
import androidx.health.services.client.MeasureCallback
import androidx.health.services.client.data.Availability
import androidx.health.services.client.data.DataPointContainer
import androidx.health.services.client.data.DataType
import androidx.health.services.client.data.DataTypeAvailability
import androidx.health.services.client.data.DeltaDataType
import androidx.health.services.client.data.HeartRateAccuracy
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.guava.await

// Pulso con Health Services, modo MEDICIÓN (MeasureClient): el sensor se
// enciende solo mientras la persona mide y se apaga al terminar. Es la API
// recomendada para el pulso en Wear OS; requiere READ_HEART_RATE (Wear OS 6).
class MedidorHealthServices(context: Context) : Medidor {
    private val cliente = HealthServices.getClient(context).measureClient

    override suspend fun disponible(): Boolean =
        DataType.HEART_RATE_BPM in cliente.getCapabilitiesAsync().await().supportedDataTypesMeasure

    override fun medir(): Flow<EventoSensor> = callbackFlow {
        val callback = object : MeasureCallback {
            override fun onAvailabilityChanged(dataType: DeltaDataType<*, *>, availability: Availability) {
                if (availability == DataTypeAvailability.UNAVAILABLE_DEVICE_OFF_BODY) {
                    trySend(EventoSensor.FueraDeLaMuneca)
                }
            }

            override fun onDataReceived(data: DataPointContainer) {
                for (punto in data.getData(DataType.HEART_RATE_BPM)) {
                    // Sin estado informado se acepta; con estado, solo precisión media o alta
                    val estado = (punto.accuracy as? HeartRateAccuracy)?.sensorStatus
                    val confiable = estado == null ||
                        estado == HeartRateAccuracy.SensorStatus.ACCURACY_HIGH ||
                        estado == HeartRateAccuracy.SensorStatus.ACCURACY_MEDIUM
                    trySend(EventoSensor.Muestra(punto.value, confiable))
                }
            }
        }
        cliente.registerMeasureCallback(DataType.HEART_RATE_BPM, callback)
        // Al terminar o cancelar la medición, el sensor se apaga
        awaitClose { cliente.unregisterMeasureCallbackAsync(DataType.HEART_RATE_BPM, callback) }
    }
}
