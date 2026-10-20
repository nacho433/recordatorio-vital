// Selector del nivel de accesibilidad con vista previa real (Fase 8.1).
// Cada opción se renderiza EN su propio nivel (TemaProvider anidado): la
// persona ve cómo va a quedar la app antes de elegir. Elegir a mano marca
// ajuste_manual: el motor de sugerencias (8.2) deja de proponer cambios.
import { StyleSheet, Text, View } from 'react-native';
import { NIVELES, NIVELES_ORDEN } from '@rv/client';
import { Boton, Parrafo } from '../ui/components';
import { TemaProvider, useEstilos } from '../ui/tema';

function VistaPrevia({ nivel, actual, onElegir }) {
  const styles = useEstilos(crearEstilos);
  const n = NIVELES[nivel];
  return (
    <View style={[styles.tarjeta, actual && styles.actual]} accessibilityLabel={`Nivel ${n.nombre}${actual ? ', el que usás ahora' : ''}`}>
      <Text style={styles.nombre}>{n.nombre}{actual ? ' (el que usás ahora)' : ''}</Text>
      <Parrafo>{n.descripcion}</Parrafo>
      <Text style={styles.ejemplo}>Ejemplo: Enalapril 10 mg, a las 20:00</Text>
      <Boton
        titulo={actual ? 'Elegido' : `Elegir ${n.nombre}`}
        variante={actual ? 'secundario' : 'primario'}
        deshabilitado={actual}
        onPress={() => onElegir(nivel)}
      />
    </View>
  );
}

export function SelectorDeNivel({ nivel, onElegir }) {
  return (
    <View style={{ gap: 16 }}>
      {NIVELES_ORDEN.map((n) => (
        <TemaProvider key={n} nivel={n}>
          <VistaPrevia nivel={n} actual={n === nivel} onElegir={onElegir} />
        </TemaProvider>
      ))}
    </View>
  );
}

const crearEstilos = ({ colors, font, espacio, bordeAncho }) => StyleSheet.create({
  tarjeta: {
    gap: espacio / 2, padding: 16, borderRadius: 14, backgroundColor: colors.tarjeta,
    borderWidth: bordeAncho - 1, borderColor: colors.bordeTarjeta,
  },
  actual: { borderWidth: bordeAncho + 1, borderColor: colors.primario },
  nombre: { fontSize: font.grande, fontWeight: '700', color: colors.texto },
  ejemplo: { fontSize: font.normal, color: colors.texto, fontWeight: '600' },
});
