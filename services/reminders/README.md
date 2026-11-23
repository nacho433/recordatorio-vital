# Servicio reminders (puerto 3002)

Medicamentos, horarios, citas y estudios; generación de recordatorios y confirmación de tomas.
Todas las rutas cuelgan de `/reminders/users/:userId`. El gateway decide si quien llama puede leer (GET) o gestionar (resto) los datos de ese usuario. El servicio reverifica el JWT y filtra cada consulta por `userId`.

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/medications?incluirInactivos=true` | Lista con `horarios[]` |
| POST | `/medications` | `{ nombre, dosis?, instrucciones?, fecha_inicio?, fecha_fin?, horarios: [{ hora: 'HH:MM', dias_semana?: [0..6] }] }` |
| GET/PATCH | `/medications/:id` | En PATCH, `horarios` reemplaza todos los horarios |
| DELETE | `/medications/:id` | Baja lógica (`activo = false`); conserva el historial |
| GET | `/appointments?from&to` | Citas, estudios y análisis |
| POST | `/appointments` | `{ categoria, titulo, fecha_hora, profesional_especialidad?, lugar?, notas? }` |
| GET/PATCH | `/appointments/:id` | Reprogramar o cambiar `estado` (`agendada`, `confirmada`, `realizada`) |
| DELETE | `/appointments/:id` | Pasa a `cancelada` |
| GET | `/feed?from&to` | Feed unificado (por defecto de −12 h a +48 h; máximo 31 días), con el `detalle` para mostrar |
| GET | `/controles-presion?incluirInactivos=true` | Controles de presión (6R.6a) |
| POST | `/controles-presion` | `{ hora: 'HH:MM', frecuencia_tipo: 'cada_n_dias' \| 'dias_semana', cada_n_dias? (1 a 365), dias_semana? ([0..6]), fecha_inicio: 'AAAA-MM-DD' }`. La frecuencia va completa (el tipo con su parámetro) y **no tiene valor por defecto**: la indica el médico (regla 7.1). `creado_por` sale del JWT: la persona o un acompañante con `gestion_completa` |
| GET/PATCH | `/controles-presion/:id` | En PATCH, cambiar la frecuencia exige el tipo con su parámetro; el del otro tipo queda en NULL. Actualiza `updated_at` y regenera |
| DELETE | `/controles-presion/:id` | Baja lógica (`activo = false`); conserva el historial |
| POST | `/instances/:id/confirm` | `{ canal: 'toque' \| 'voz' \| 'automatico', confirmado_en? }`. Es idempotente. `automatico` solo vale para `medicion_presion` (400 en un remedio) |

`dias_semana`: 0 = domingo … 6 = sábado, la misma convención en remedios y controles de presión.

**Interno** (`X-Internal-Token`; lo usa reports): `GET /internal/users/:userId/adherencia?dias=N` (de 1 a 90 días) devuelve, por día local de la persona, cuántas tomas quedaron confirmadas, sin confirmar y pendientes. Solo cuenta tomas cuya hora ya pasó; las citas no cuentan.

**Interno para prediction** (Fase 7.4, `X-Internal-Token`). prediction no lee este esquema (regla 3):
- `GET /internal/users/:userId/tomas-resueltas?dias=N` (de 1 a 30, por defecto 7): tomas de medicación confirmadas u omitidas de los últimos N días, en orden, con la zona horaria de la persona. Es el historial para calcular las variables del modelo.
- `GET /internal/tomas-proximas?desde_min=30&hasta_min=90`: tomas de medicación sin resolver que vencen en esa ventana, de todas las personas, con el nombre del remedio para el aviso amable.

## Generación de recordatorios
- Se materializan `reminder_instances` en una **ventana móvil de 48 h**:
  - tomas: la hora local se pasa a UTC con la `zona_horaria` del usuario (la provee auth), respetando los cambios de horario;
  - citas: avisos 24 h, 2 h y 30 min antes (el último, para tener tiempo de salir).
- La generación es idempotente gracias al índice único `(tipo_origen, origen_id, programado_para)`.
- Corre al dar de alta o editar algo, y cada 15 min en un job. Si auth no responde, el alta funciona igual y el job completa la generación después.
- Al editar o dar de baja, se descartan las instancias futuras `pendiente` de ese origen y se regeneran.
- En instancias de medicación, `origen_id` es `medications.id`.
- **Controles de presión (6R.6a):** instancias `medicion_presion` con `origen_id` = `controles_presion.id`. Usan el **mismo recorrido de días** que los remedios (`dailyOccurrences` en `schedule.js`), con el mismo `localTimeToInstant` y la zona de auth. "Cada N días" se cuenta por **fecha local ISO** desde `fecha_inicio`, así un cambio de horario no corre el ciclo. En el feed, su `detalle` es solo la configuración, sin valores de salud.
- **La app usa el feed para programar notificaciones locales** (regla 7.2: los recordatorios no dependen de la conexión). Tiene que sincronizar al menos una vez cada 48 h.

## Confirmación
- Acepta el instante del dispositivo (`confirmado_en`, con offset), lo que permite confirmar sin conexión; rechaza instantes más de 5 min en el futuro.
- Confirmar dos veces devuelve el mismo resultado y publica una sola vez.
- Una toma ya marcada `omitido` se puede confirmar tarde, cuando llega una sincronización offline. El evento lleva `estado_anterior`.
- **Mediciones de presión (6R.6a, A1 y A3):** las cumple la app cuando hay una lectura de presión con `medido_en` entre 60 min antes y 4 h después de la hora (`VENTANA_MEDICION` de `@rv/client`), con `canal = automatico`: medición **con registro**. `toque` y `voz` son autorreporte ("me medí con otro equipo"), **sin registro**. En el piloto solo `automatico` cuenta como medición con dato. Confirmar una medición **no publica** `toma_confirmada`.

## Jobs y eventos
| Job | Frecuencia | Efecto |
|---|---|---|
| generación | 15 min | ventana móvil de instancias |
| omisión | 1 min | tomas sin confirmar `OMISSION_MINUTES` (60) después → `omitido` y publica `reminders.toma_omitida`. Controles de presión sin medición 4 h después → `omitido` **en silencio**, sin ningún evento (A2, D8): no avisa al acompañante y prediction no se entera; el panel muestra "No se midió" |
| citas | 1 min | aviso cuyo momento llegó → `notificado` y publica `reminders.cita_proxima` (salvo que la cita ya haya pasado) |

Al confirmar una **toma** se publica `reminders.toma_confirmada`. La adherencia (reportes y los endpoints internos de prediction) cuenta solo `tipo_origen = 'medicacion'`: los controles de presión no la tocan, verificado por tests.

## Variables de entorno
`DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `INTERNAL_TOKEN`, `AUTH_URL`, `OMISSION_MINUTES`.

## Límites conocidos
- Los jobs usan `setInterval` y asumen una sola instancia. El índice único evita duplicados, pero a escala corresponde Cloud Scheduler.
- Entre el cambio de estado en la base y la publicación en el bus no hay outbox: si Redis falla justo en ese momento, el evento se pierde (queda en el log). Se puede mejorar con un patrón outbox.
- Las particiones cubren 2026 y 2027.
