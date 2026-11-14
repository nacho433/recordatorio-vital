// Rutas del panel. El estado de sesión viene del AuthProvider compartido
// (@rv/client/react), el mismo que usa la app móvil.
import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { AuthProvider } from '@rv/client/react';
import { auth } from './servicios';
import { Marco } from './marco/Marco';
import { Login } from './paginas/Login';
import { Registro } from './paginas/Registro';
import { Inicio } from './paginas/Inicio';
import { Alertas } from './paginas/Alertas';
import { Persona } from './paginas/Persona';
import { FormRemedio } from './paginas/FormRemedio';
import { FormCita } from './paginas/FormCita';
import { Avisos } from './paginas/Avisos';
import { FormControlPresion } from './paginas/ControlesPresion';
// La página de reportes trae la librería de gráficos: se carga recién al abrirla
const Reporte = lazy(() => import('./paginas/Reporte').then((m) => ({ default: m.Reporte })));
const Salud = lazy(() => import('./paginas/Salud').then((m) => ({ default: m.Salud })));
import { NoEncontrada } from './paginas/NoEncontrada';

export function Rutas() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/registro" element={<Registro />} />
      <Route element={<Marco />}>
        <Route index element={<Inicio />} />
        <Route path="personas/:id" element={<Persona />} />
        <Route path="personas/:id/remedios/nuevo" element={<FormRemedio />} />
        <Route path="personas/:id/remedios/:medId" element={<FormRemedio />} />
        <Route path="personas/:id/citas/nueva" element={<FormCita />} />
        <Route path="personas/:id/citas/:citaId" element={<FormCita />} />
        <Route path="personas/:id/avisos" element={<Avisos />} />
        <Route
          path="personas/:id/reporte"
          element={<Suspense fallback={<p role="status">Cargando…</p>}><Reporte /></Suspense>}
        />
        <Route
          path="personas/:id/salud"
          element={<Suspense fallback={<p role="status">Cargando…</p>}><Salud /></Suspense>}
        />
        {/* Controles de presión (6R.6b): requieren gestion_completa */}
        <Route path="personas/:id/salud/controles/nuevo" element={<FormControlPresion />} />
        <Route path="personas/:id/salud/controles/:controlId" element={<FormControlPresion />} />
        <Route path="alertas" element={<Alertas />} />
        <Route path="*" element={<NoEncontrada />} />
      </Route>
    </Routes>
  );
}

export function App({ controller = auth }) {
  return (
    <AuthProvider controller={controller}>
      <BrowserRouter>
        <Rutas />
      </BrowserRouter>
    </AuthProvider>
  );
}
