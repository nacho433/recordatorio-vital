// Endpoints del gateway usados por la app (rutas definidas en las Fases 1 y 2)

export function createEndpoints(api) {
  const r = (userId) => `/reminders/users/${userId}`;
  return {
    // auth
    login: (email, password) => api.publicPost('/auth/login', { email, password }),
    register: (data) => api.publicPost('/auth/register', data),
    logout: (refreshToken) => api.publicPost('/auth/logout', { refreshToken }),
    me: () => api.get('/users/me'),

    // reminders
    feed: (userId, { from, to } = {}) => {
      const q = new URLSearchParams();
      if (from) q.set('from', from);
      if (to) q.set('to', to);
      const qs = q.toString();
      return api.get(`${r(userId)}/feed${qs ? `?${qs}` : ''}`);
    },
    confirm: (userId, instanceId, { canal, confirmado_en }) =>
      api.post(`${r(userId)}/instances/${instanceId}/confirm`, { canal, confirmado_en }),
    medications: (userId, { incluirInactivos = false } = {}) =>
      api.get(`${r(userId)}/medications${incluirInactivos ? '?incluirInactivos=true' : ''}`),
    createMedication: (userId, data) => api.post(`${r(userId)}/medications`, data),
    appointments: (userId, { from, to } = {}) => {
      const q = new URLSearchParams();
      if (from) q.set('from', from);
      if (to) q.set('to', to);
      const qs = q.toString();
      return api.get(`${r(userId)}/appointments${qs ? `?${qs}` : ''}`);
    },
    createAppointment: (userId, data) => api.post(`${r(userId)}/appointments`, data),

    // vínculos
    relationships: () => api.get('/relationships'),
    invite: (adulto_mayor_email, nivel_permiso) => api.post('/relationships', { adulto_mayor_email, nivel_permiso }),
    acceptRelationship: (id, nivel_permiso) => api.post(`/relationships/${id}/accept`, { nivel_permiso }),
    revokeRelationship: (id) => api.post(`/relationships/${id}/revoke`, {}),

    // notificaciones
    registerDevice: (plataforma, push_token) => api.post('/notifications/device-tokens', { plataforma, push_token }),
    deactivateDevice: (id) => api.del(`/notifications/device-tokens/${id}`),
    notificationLog: (userId) => api.get(`/notifications/users/${userId}/log`),
    ackNotification: (id) => api.post(`/notifications/log/${id}/ack`, {}),
  };
}
