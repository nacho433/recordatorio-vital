# Servicio reports (puerto 3005)

Agrega métricas para el panel. **No tiene tablas propias ni lee esquemas ajenos:** pide los datos al servicio dueño por su endpoint interno (regla 3).

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/reports/users/:userId/adherencia?dias=7` | Reporte de 1 a 90 días. El gateway exige permiso de lectura sobre esa persona |

Respuesta:
```json
{
  "zona_horaria": "America/Argentina/Buenos_Aires",
  "desde": "2026-10-04", "hasta": "2026-10-10",
  "dias": [{ "fecha": "2026-10-04", "confirmadas": 2, "confirmadas_por_voz": 1, "confirmadas_por_toque": 1, "omitidas": 0, "pendientes": 0, "porcentaje": 100 }],
  "total": { "confirmadas": 9, "confirmadas_por_voz": 4, "confirmadas_por_toque": 5, "omitidas": 2, "pendientes": 1, "porcentaje": 82 },
  "dias_con_tomas_sin_confirmar": 2
}
```

## Cálculo
- **Adherencia** = tomadas / (tomadas + sin confirmar).
- Las **pendientes** (tomas de hoy que todavía pueden confirmarse) **no cuentan** en el porcentaje.
- Si no hay tomas resueltas, el porcentaje es `null`, nunca un 0 engañoso.
- **Canal:** `confirmadas_por_voz` y `confirmadas_por_toque` salen de `reminder_instances.canal_confirmacion` (columna de la Fase 1, sin migración).
- Los días son los de la **zona horaria de la persona**: reminders hace el corte.
- Es un recuento de hechos, sin interpretación clínica (regla 7.1).

## Fuentes
- `reminders /internal/users/:id/adherencia?dias=N`: conteos diarios de tomas ya vencidas.
- Las caídas no se suman todavía: se van a incorporar en la Fase 6, desde el servicio health.

## Variables de entorno
`JWT_SECRET`, `INTERNAL_TOKEN`, `REMINDERS_URL`.
