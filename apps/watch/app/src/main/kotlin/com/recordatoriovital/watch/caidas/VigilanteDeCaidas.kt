package com.recordatoriovital.watch.caidas

// Une el detector con el sensor de muñeca (Fase 6R.3b). El detector solo ve
// aceleración: el reloj suelto que se cae al piso tiene el mismo patrón que una
// caída. Lo que los separa es si el reloj está PUESTO.
//
// - Con el reloj fuera de la muñeca, las muestras se ignoran y el detector se
//   reinicia (un patrón a medio armar no sobrevive a sacarse el reloj).
// - Si el reloj no tiene sensor de muñeca (puesto = null), no se puede filtrar:
//   se procesa igual. Es un límite declarado; el Galaxy Watch sí lo tiene.
//
// Las marcas de tiempo son las de cada muestra del sensor (event.timestamp), no
// la llegada del lote: el lote por hardware entrega varios segundos juntos y no
// tiene que distorsionar las ventanas de las fases.
class VigilanteDeCaidas(private val detector: DetectorDeCaidas = DetectorDeCaidas()) {
    var puesto: Boolean? = null
        private set

    fun alCambiarMuneca(estaPuesto: Boolean) {
        if (!estaPuesto) detector.reiniciar()
        puesto = estaPuesto
    }

    // Devuelve el instante del golpe (en la base de tiempo de las muestras) si
    // hubo una caída con el reloj puesto
    fun alRecibir(muestra: Muestra): Long? {
        if (puesto == false) return null
        return detector.agregar(muestra)
    }
}
