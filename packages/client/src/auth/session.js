// Sesión del usuario.
// - Access token: solo en memoria (dura 15 min).
// - Refresh token y datos del usuario: en SecureStore (cifrado con el Keystore
//   de Android), para que la sesión sobreviva al cerrar la app y funcione offline.
const KEY_REFRESH = 'rv.refreshToken';
const KEY_USER = 'rv.user';

export function createSession(secureStore) {
  let accessToken = null;
  let onExpiredHandler = async () => {};

  return {
    getAccessToken: () => accessToken,
    getRefreshToken: () => secureStore.getItemAsync(KEY_REFRESH),

    async saveTokens({ accessToken: at, refreshToken, user }) {
      accessToken = at;
      if (refreshToken) await secureStore.setItemAsync(KEY_REFRESH, refreshToken);
      if (user) await secureStore.setItemAsync(KEY_USER, JSON.stringify(user));
    },

    async getStoredUser() {
      const raw = await secureStore.getItemAsync(KEY_USER);
      return raw ? JSON.parse(raw) : null;
    },

    async clear() {
      accessToken = null;
      await secureStore.deleteItemAsync(KEY_REFRESH);
      await secureStore.deleteItemAsync(KEY_USER);
    },

    setOnExpired(fn) { onExpiredHandler = fn; },
    onExpired: () => onExpiredHandler(),
  };
}
