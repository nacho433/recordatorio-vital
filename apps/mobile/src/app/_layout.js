// Antes que nada: conecta la sesión con la capa offline y define las tareas de fondo
import '../arranque';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, useAuth } from '@rv/client/react';
import { usePush } from '../push/usePush';
import { auth } from '../services';
import { TemaProvider, useTema } from '../ui/tema';
import { useNivelAccesibilidad } from '../accesibilidad/useNivelAccesibilidad';
import { ToquesContext } from '../ui/components';
import { AvisoProvider } from '../ui/aviso';
import { motor } from '../sync';
import { estudio } from '../estudio';
import { CapaToquesFallidos } from '../estudio/CapaToquesFallidos';

// Toques accidentales: telemetría local del motor (8.2a) y, si hay una sesión de
// estudio abierta, la instrumentación del piloto (8.2b)
const TOQUES = { toqueRepetido: () => { motor.registrarToqueAccidental(); estudio.toqueAccidental(); } };
const alTocarFallido = () => { estudio.toqueFallido(); };

function Navegacion() {
  const { status } = useAuth();
  usePush(status === 'signedIn');
  const { font } = useTema();
  // Los grupos (adulto) y (cuidador) tienen su propio Stack con encabezado: el de la
  // raíz mostraba además el nombre del grupo, "(adulto)", encima del título
  return (
    <Stack screenOptions={{ headerTitleStyle: { fontSize: font.grande } }}>
      <Stack.Screen name="(adulto)" options={{ headerShown: false }} />
      <Stack.Screen name="(cuidador)" options={{ headerShown: false }} />
    </Stack>
  );
}

export default function RootLayout() {
  const nivel = useNivelAccesibilidad();
  return (
    <AuthProvider controller={auth}>
      {/* Nivel de accesibilidad de la persona (Fase 8): presentación, nunca estructura */}
      <TemaProvider nivel={nivel}>
        <ToquesContext.Provider value={TOQUES}>
          <StatusBar style="dark" />
          {/* Instrumentación del piloto: solo cuenta los toques que nada reclama (8.2b) */}
          <CapaToquesFallidos alTocarFallido={alTocarFallido}>
            {/* Aviso de resultado (5b): sobrevive a la navegación */}
            <AvisoProvider>
              <Navegacion />
            </AvisoProvider>
          </CapaToquesFallidos>
        </ToquesContext.Provider>
      </TemaProvider>
    </AuthProvider>
  );
}
