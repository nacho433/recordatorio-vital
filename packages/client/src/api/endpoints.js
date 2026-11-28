// Endpoints del gateway usados por la app (rutas definidas en las Fases 1 y 2)

export function createEndpoints(api) {
  const r = (userId) => `/reminders/users/${userId}`;
  return {
    // auth
    login: (email, password) => api.publicPost('/auth/login', { email, password }),
    register: (data) => api.publicPost('/auth/register', data),
    logout: (refreshToken) => api.publicPost('/auth/logout', { refreshToken }),
    me: () => api.get('/users/me'),
    // perfil de accesibilidad propio (Fase 8): nivel del motor, en auth.accessibility_profiles
    perfilAccesibilidad: () => api.get('/accessibility-profile'),
    guardarPerfilAccesibilidad: (perfil) => api.put('/accessibility-profile', perfil),
    // perfil de otra persona (panel): GET con vínculo; PUT con gestion_completa, siempre como ajuste manual
    perfilAccesibilidadDe: (userId) => api.get(`/accessibility-profile/users/${userId}`),
    guardarPerfilAccesibilidadDe: (userId, perfil) => api.put(`/accessibility-profile/users/${userId}`, perfil),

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
    updateMedication: (userId, id, data) => api.patch(`${r(userId)}/medications/${id}`, data),
    deactivateMedication: (userId, id) => api.del(`${r(userId)}/medications/${id}`),
    // Controles de presión (6R.6a): la frecuencia la indica el médico
    controlesPresion: (userId, { incluirInactivos = false } = {}) =>
      api.get(`${r(userId)}/controles-presion${incluirInactivos ? '?incluirInactivos=true' : ''}`),
    crearControlPresion: (userId, data) => api.post(`${r(userId)}/controles-presion`, data),
    actualizarControlPresion: (userId, id, data) => api.patch(`${r(userId)}/controles-presion/${id}`, data),
    desactivarControlPresion: (userId, id) => api.del(`${r(userId)}/controles-presion/${id}`),
    appointments: (userId, { from, to } = {}) => {
      const q = new URLSearchParams();
      if (from) q.set('from', from);
      if (to) q.set('to', to);
      const qs = q.toString();
      return api.get(`${r(userId)}/appointments${qs ? `?${qs}` : ''}`);
    },
    createAppointment: (userId, data) => api.post(`${r(userId)}/appointments`, data),
    updateAppointment: (userId, id, data) => api.patch(`${r(userId)}/appointments/${id}`, data),
    cancelAppointment: (userId, id) => api.del(`${r(userId)}/appointments/${id}`),

    // vínculos
    relationships: () => api.get('/relationships'),
    invite: (adulto_mayor_email, nivel_permiso) => api.post('/relationships', { adulto_mayor_email, nivel_permiso }),
    acceptRelationship: (id, nivel_permiso) => api.post(`/relationships/${id}/accept`, { nivel_permiso }),
    revokeRelationship: (id) => api.post(`/relationships/${id}/revoke`, {}),
    changePermission: (id, nivel_permiso) => api.patch(`/relationships/${id}`, { nivel_permiso }),
    // Fase 6U.1: "Puede ver mi ubicación" (la persona o un acompañante con gestion_completa)
    cambiarPermisoUbicacion: (id, puede_ver_ubicacion) => api.put(`/relationships/${id}/ubicacion`, { puede_ver_ubicacion }),

    // notificaciones
    registerDevice: (plataforma, push_token) => api.post('/notifications/device-tokens', { plataforma, push_token }),
    deactivateDevice: (id) => api.del(`/notifications/device-tokens/${id}`),
    notificationLog: (userId) => api.get(`/notifications/users/${userId}/log`),

    // reportes (servicio reports)
    adherencia: (userId, dias = 7) => api.get(`/reports/users/${userId}/adherencia?dias=${dias}`),

    // métricas de voz (servicio voice; solo metadatos)
    registrarInteraccionVoz: (interaccion) => api.post('/voice/interactions', interaccion),
    resumenVoz: (userId, dias = 30) => api.get(`/voice/users/${userId}/resumen?dias=${dias}`),
    // asistente conversacional (Fase 7.6): proxy a Claude en voice; no se guarda el texto
    // Contexto mínimo: nombre de pila, fecha local, tomas de hoy y de mañana y citas de 7 días
    asistente: ({ nombre, hoy, tomas_hoy, tomas_manana, citas, mensajes }) =>
      api.post('/voice/asistente', { nombre, hoy, tomas_hoy, tomas_manana, citas, mensajes }),
    ackNotification: (id) => api.post(`/notifications/log/${id}/ack`, {}),

    // reglas de escalamiento (tabla notifications.escalation_rules de la Fase 2.5)
    escalationRules: (userId) => api.get(`/notifications/users/${userId}/escalation-rules`),
    createEscalationRule: (userId, regla) => api.post(`/notifications/users/${userId}/escalation-rules`, regla),
    updateEscalationRule: (userId, id, regla) => api.put(`/notifications/users/${userId}/escalation-rules/${id}`, regla),
    deleteEscalationRule: (userId, id) => api.del(`/notifications/users/${userId}/escalation-rules/${id}`),

    // salud (servicio health; solo Android en la app). Fechas en ISO con zona horaria
    registrarLecturas: (lecturas) => api.post('/salud/lecturas', { lecturas }),
    lecturasPresion: (userId, { desde, hasta } = {}) => {
      const q = new URLSearchParams();
      if (desde) q.set('desde', desde);
      if (hasta) q.set('hasta', hasta);
      const qs = q.toString();
      return api.get(`/salud/users/${userId}/lecturas${qs ? `?${qs}` : ''}`);
    },
    // Mediana de 30 días de las lecturas de brazalete (6R.6b): referencia de calidad
    // del dato para verificarLecturaReloj; la app la cachea en sync_meta
    referenciaPresion: (userId) => api.get(`/salud/users/${userId}/referencia-presion`),
    // Fase 6U.2: ubicación del teléfono (el gateway exige "Puede ver mi ubicación")
    pedirUbicacion: (userId) => api.post(`/salud/users/${userId}/ubicacion/pedidos`, {}),
    ubicacion: (userId, { pedidoId } = {}) =>
      api.get(`/salud/users/${userId}/ubicacion${pedidoId ? `?pedido_id=${encodeURIComponent(pedidoId)}` : ''}`),
    pedidosUbicacion: (userId) => api.get(`/salud/users/${userId}/ubicacion/pedidos`),
    // El teléfono de la persona informa su posición (respuesta a un pedido o sync)
    enviarUbicacion: ({ lat, lon }, obtenida_en, pedidoId) =>
      api.post('/salud/ubicacion', { ubicacion: { lat, lon }, obtenida_en, ...(pedidoId && { pedido_id: pedidoId }) }),
    // origen: 'automatico' para la caída que detectó el reloj (6R.4); sin él, el
    // servidor la toma como botón de ayuda. detectado_en va TAL CUAL lo midió el
    // reloj (nunca la hora de llegada): la idempotencia es por (user_id, detectado_en)
    registrarCaida: (detectado_en, ubicacion, { origen } = {}) =>
      api.post('/salud/caidas', { detectado_en, ...(ubicacion && { ubicacion }), ...(origen && { origen }) }),
    // Token de caídas (6R.4a): alcance limitado, solo POST /salud/caidas; 7 días
    tokenCaidas: () => api.post('/auth/token-caidas', {}),
    resolverCaida: (userId, id) => api.post(`/salud/users/${userId}/caidas/${id}/resolver`, {}),
    caidas: (userId) => api.get(`/salud/users/${userId}/caidas`),
    alertasSalud: (userId) => api.get(`/salud/users/${userId}/alertas`),
  };
}
