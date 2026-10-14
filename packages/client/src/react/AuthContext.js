// Contexto de React sobre el controlador de sesión, compartido por la app y el
// panel. Sin JSX (createElement) para que Metro y Vite lo usen tal cual.
import { createContext, createElement, useContext, useEffect, useSyncExternalStore } from 'react';

const AuthContext = createContext(null);

export function AuthProvider({ controller, children }) {
  useEffect(() => { controller.restore(); }, [controller]);
  return createElement(AuthContext.Provider, { value: controller }, children);
}

export function useAuth() {
  const controller = useContext(AuthContext);
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  return { ...state, signIn: controller.signIn, signUp: controller.signUp, signOut: controller.signOut };
}
