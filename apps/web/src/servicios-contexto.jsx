// Endpoints disponibles para las páginas por contexto (los tests inyectan dobles)
import { createContext, useContext } from 'react';
import { endpoints as endpointsReales } from './servicios';

const EndpointsContext = createContext(endpointsReales);

export function EndpointsProvider({ endpoints, children }) {
  return <EndpointsContext.Provider value={endpoints}>{children}</EndpointsContext.Provider>;
}

export const useEndpoints = () => useContext(EndpointsContext);
