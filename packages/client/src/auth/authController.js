// Lógica de sesión, independiente de React (testeable).
// Estados: 'loading' → 'signedIn' | 'signedOut'.
// hooks: onSignedIn(user) (registrar push, arrancar sync), beforeSignOut()
// (subir la cola pendiente), afterSignOut() (limpiar datos locales).

export function createAuthController({ endpoints, session, hooks = {} }) {
  let state = { status: 'loading', user: null };
  const listeners = new Set();

  const set = (next) => {
    state = next;
    listeners.forEach((l) => l(state));
  };

  async function enter(user) {
    set({ status: 'signedIn', user });
    try {
      await hooks.onSignedIn?.(user);
    } catch {
      // registrar push o sincronizar puede fallar sin red: no impide usar la app
    }
  }

  async function clearLocal() {
    await session.clear();
    await hooks.afterSignOut?.();
    set({ status: 'signedOut', user: null });
  }

  // Si el servidor rechaza el refresh token, la sesión terminó
  session.setOnExpired(() => clearLocal());

  return {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    // Al abrir la app: si hay sesión guardada se entra directo, aun sin red
    async restore() {
      const [user, refresh] = await Promise.all([session.getStoredUser(), session.getRefreshToken()]);
      if (!user || !refresh) {
        set({ status: 'signedOut', user: null });
        return;
      }
      await enter(user);
      // Valida la sesión y actualiza los datos si hay conexión (no bloquea)
      endpoints.me()
        .then(async (fresh) => {
          await session.saveTokens({ user: fresh });
          if (state.status === 'signedIn') set({ status: 'signedIn', user: fresh });
        })
        .catch(() => {});
    },

    async signIn(email, password) {
      const tokens = await endpoints.login(email.trim().toLowerCase(), password);
      await session.saveTokens(tokens);
      await enter(tokens.user);
    },

    async signUp(data) {
      const tokens = await endpoints.register(data);
      await session.saveTokens(tokens);
      await enter(tokens.user);
    },

    async signOut() {
      try {
        await hooks.beforeSignOut?.();
      } catch {
        // sin red: lo que no se pudo subir se informa antes en la UI
      }
      const refresh = await session.getRefreshToken();
      if (refresh) endpoints.logout(refresh).catch(() => {});
      await clearLocal();
    },
  };
}
