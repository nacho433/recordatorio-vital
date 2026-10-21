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
import { motor } from '../sync';

// Telemetría local del motor de accesibilidad (solo cuenta; nunca sale del teléfono)
const TOQUES = { toqueRepetido: () => motor.registrarToqueAccidental() };

function Navegacion() {
  const { status } = useAuth();
  usePush(status === 'signedIn');
  const { font } = useTema();
  return <Stack screenOptions={{ headerTitleStyle: { fontSize: font.grande } }} />;
}

export default function RootLayout() {
  const nivel = useNivelAccesibilidad();
  return (
    <AuthProvider controller={auth}>
      {/* Nivel de accesibilidad de la persona (Fase 8): presentación, nunca estructura */}
      <TemaProvider nivel={nivel}>
        <ToquesContext.Provider value={TOQUES}>
          <StatusBar style="dark" />
          <Navegacion />
        </ToquesContext.Provider>
      </TemaProvider>
    </AuthProvider>
  );
}
