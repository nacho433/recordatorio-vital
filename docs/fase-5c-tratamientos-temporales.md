# Fase 5c: tratamientos temporales

Aprobada el 2026-12-04, antes de la Fase 9. Permite agendar un remedio por un tiempo
("Omeprazol todos los días a las 8 por dos semanas"), de modo que las tomas se generen
solo durante ese período. Lo que ya funcionaba (remedios sin fecha de fin) no cambia.

## Punto de partida (no hace falta migración)

- `reminders.medications` tiene `fecha_inicio` y `fecha_fin` (DATE, opcionales) desde la
  Fase 1 (`1700000000001_reminders_init.sql`).
- El generador ya las respeta: fuera del rango no crea tomas (`medicationOccurrences` en
  `services/reminders/src/services/schedule.js`).
- El servidor rechaza un fin anterior al inicio, y al editar un remedio borra las tomas
  futuras pendientes y las vuelve a generar (`deleteFuturePending`).
- El panel ya tiene "Desde" y "Hasta" en el formulario de remedio.

Faltaba: la duración en el formulario de la app, en la agenda por voz y mostrarla.

## Decisiones

- **D1. La duración cuenta el día de inicio.** "Por N días" termina N − 1 días después del
  inicio; "por N semanas", 7·N − 1 días después. Omeprazol por 2 semanas desde el jueves
  4 de diciembre → `fecha_fin` = miércoles 17 de diciembre.
- **D2. Siempre se muestra o se lee la fecha final** ("hasta el miércoles 17 de
  diciembre"). La persona confirma una fecha concreta, no una cuenta.
- **D3. Sin duración por defecto.** Vacío significa "sin fecha de fin", como hasta ahora:
  la app no sugiere cuánto dura un tratamiento (regla 7.1).
- **D4. Empieza hoy, aunque ya haya pasado la hora de hoy** (decisión de Ignacio, sobre la
  recomendación). La fecha final leída lo deja claro; si la persona quiere otra, la cambia
  desde el panel, que admite cualquier "Desde" y "Hasta".
- **D5. La voz no admite "por un mes"** (decisión de Ignacio, sobre la recomendación): es
  ambiguo (30 días o el mismo día del mes siguiente). Responde "Decímelo en días o en
  semanas". Sí admite "por / durante N días o semanas", "por una semana" y "hasta el
  15 de diciembre".
- **D6. Un remedio terminado no se borra:** queda con su historial y en la adherencia. El
  panel lo muestra como "Tratamiento terminado".
- **Offline sin cambios (regla 7.2):** las alarmas salen de las tomas generadas; después
  del último día ya no hay tomas que programar.

## Etapas (un commit por etapa, tests en verde)

- **T.0:** este documento y la referencia en CLAUDE.md.
- **T.1:** regla de la duración en `@rv/client` (función pura con tests) y la pregunta
  "¿Por cuánto tiempo?" en el formulario de la app: "Sin fecha de fin" (marcada) o
  "Por un tiempo" (cantidad, días o semanas, y "Última toma: …").
- **T.2:** voz: el intérprete de agenda reconoce la duración, la lectura de confirmación
  nombra la fecha final y se guarda con `fecha_inicio` y `fecha_fin`; caso de contrato.
- **T.3:** panel: "Del 4/12 al 17/12" en la lista de remedios y, después del último día,
  "Tratamiento terminado".
- **T.4:** compilar la release y probarlo en el A52.

## Riesgos y límites

- El reconocedor puede devolver "2 semanas", "dos semana" o "dos semanas" con otra
  forma: lo cubren los tests con variantes y la fecha leída en la confirmación.
- Un tratamiento en curso no se extiende desde la app: se edita en el panel.
