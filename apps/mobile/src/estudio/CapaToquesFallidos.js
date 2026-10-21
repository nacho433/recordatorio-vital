// Capa raíz que cuenta los toques fallidos (Fase 8.2b): toques que no caen en
// ningún elemento tocable.
//
// Usa el sistema de "responder" de React Native: cuando se toca la pantalla, el
// elemento tocable más profundo (botón, campo, opción) reclama el toque. Solo
// si NADIE lo reclama, la consulta llega a esta capa raíz: lo cuenta y devuelve
// false (no lo reclama), así el toque sigue su curso normal.
//
// Regla 7.6: es una vista transparente que ocupa toda la pantalla y envuelve
// la navegación; no mueve, no tapa ni reordena nada.
import { View } from 'react-native';

export function CapaToquesFallidos({ alTocarFallido, children }) {
  return (
    <View
      style={{ flex: 1 }}
      onStartShouldSetResponder={() => {
        alTocarFallido();
        return false; // solo cuenta: nunca se queda con el toque
      }}
    >
      {children}
    </View>
  );
}
