// Contexto de React sobre el controlador de sesión
import { createContext, useContext, useEffect, useSyncExternalStore } from 'react';

const AuthContext = createContext(null);

export function AuthProvider({ controller, children }) {
  useEffect(() => { controller.restore(); }, [controller]);
  return <AuthContext.Provider value={controller}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const controller = useContext(AuthContext);
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  return { ...state, signIn: controller.signIn, signUp: controller.signUp, signOut: controller.signOut };
}
