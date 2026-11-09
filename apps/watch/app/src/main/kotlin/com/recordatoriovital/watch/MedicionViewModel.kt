package com.recordatoriovital.watch

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.recordatoriovital.watch.pulso.ControladorMedicion
import com.recordatoriovital.watch.pulso.Resultado
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

sealed interface Pantalla {
    data object Cargando : Pantalla
    data object SinPermiso : Pantalla
    data object PermisoDenegado : Pantalla
    data object NoDisponible : Pantalla
    data object Lista : Pantalla
    data object Midiendo : Pantalla
    data class Guardada(val pulso: Int) : Pantalla
    data class Error(val mensaje: String) : Pantalla
}

class MedicionViewModel(private val controlador: ControladorMedicion) : ViewModel() {
    private val _pantalla = MutableStateFlow<Pantalla>(Pantalla.Cargando)
    val pantalla: StateFlow<Pantalla> = _pantalla.asStateFlow()
    private var medicion: Job? = null

    fun alAbrir(tienePermiso: Boolean) {
        if (!tienePermiso) {
            _pantalla.value = Pantalla.SinPermiso
            return
        }
        viewModelScope.launch {
            _pantalla.value = if (controlador.disponible()) Pantalla.Lista else Pantalla.NoDisponible
        }
    }

    fun permisoRespondido(concedido: Boolean) {
        if (concedido) alAbrir(true) else _pantalla.value = Pantalla.PermisoDenegado
    }

    fun medir() = correr { controlador.medir() }

    fun enviarPrueba() = correr { controlador.enviarPrueba() }

    // Cancelar la medición apaga el sensor (se deja de recolectar el flujo)
    fun cancelar() {
        medicion?.cancel()
        _pantalla.value = Pantalla.Lista
    }

    private fun correr(accion: suspend () -> Resultado) {
        medicion?.cancel()
        medicion = viewModelScope.launch {
            _pantalla.value = Pantalla.Midiendo
            _pantalla.value = when (val r = accion()) {
                is Resultado.Guardada -> Pantalla.Guardada(r.lectura.frecuenciaCardiaca)
                is Resultado.Error -> Pantalla.Error(r.mensaje)
            }
        }
    }
}
