// Rutas del panel. El estado de sesión viene del AuthProvider compartido
// (@rv/client/react), el mismo que usa la app móvil.
import { BrowserRouter, Route, Routes } from 'react-router';
import { AuthProvider } from '@rv/client/react';
import { auth } from './servicios';
import { Marco } from './marco/Marco';
import { Login } from './paginas/Login';
import { Registro } from './paginas/Registro';
import { Inicio } from './paginas/Inicio';
import { Alertas } from './paginas/Alertas';
import { Persona } from './paginas/Persona';
import { NoEncontrada } from './paginas/NoEncontrada';

export function Rutas() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/registro" element={<Registro />} />
      <Route element={<Marco />}>
        <Route index element={<Inicio />} />
        <Route path="personas/:id" element={<Persona />} />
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
