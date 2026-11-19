# Requisito previo a la Fase 9: línea base en dispositivo

> **Decisión de Ignacio (2026-10-20):** la Fase 9 (integración, pruebas y despliegue) **no se planifica ni se empieza** hasta que los checklists de dispositivo de las fases 3, 5, 6, 7.6 y 8 se hayan corrido **juntos, en un Android físico y en verde**.

## Por qué
- Las fases 3 a 8 están completas en código. La lógica y el contrato con el backend están cubiertos por tests, pero cada fase dejó pendiente lo que solo se puede ver en el teléfono: alarmas a horario, permisos, reinicio, push real, voz, Health Connect, botón de ayuda y desbordamiento visual.
- La Fase 9 (e2e, carga, Cloud Run, Cloud SQL, Firebase) parte de que eso funciona. Desplegar sin esta línea base mezclaría fallas del dispositivo con fallas del despliegue, y serían difíciles de separar.
- Correrlos **juntos** sobre la misma compilación da una sola línea base, coherente y fechada, para la tesina.

## Equipo
- **Ideal:** un teléfono Android 13 o superior y el **Galaxy Watch 4** con la app propia de Wear OS del rediseño 6R (pulso y caídas, regla 7.5), más un **tensiómetro de brazalete** para la carga manual de presión.
- **Mínimo, si no hay reloj:** un Android 13+. Los checklists del reloj quedan como **no ejecutados**, nunca como "en verde", y se anota el motivo.
- **Rediseño 6R (2026-11-08):** ya no hace falta Samsung Health Monitor ni calibrarlo. Ver [`docs/decision-fase6.md`](decision-fase6.md).

## Preparación (una sola vez)
1. Entorno levantado (`docker compose up -d`) y la PC y el teléfono en la misma red.
2. **Una sola compilación** con `npm run android:compilar` en `apps/mobile` (Gradle desde `R:` con el JDK 21, Metro desde `C:` y túnel `adb reverse`; ver "Compilar en Windows" en `apps/mobile/README.md`), con:
   - `EXPO_PUBLIC_CODIGO_PILOTO` en `apps/mobile/.env`, fuera del repo;
   - FCM configurado para el push real: `google-services.json` en `apps/mobile/`, la cuenta de servicio en `secrets/firebase-service-account.json` y `PUSH_PROVIDER=fcm` en el `.env` de la raíz (el compose lo toma de ahí; el `.env.example` versionado no se toca);
   - **reactivar `PUSH_PROVIDER`:** el 2026-11-19 se comentó esa línea en el `.env` de la raíz para la corrida de validación con el proveedor simulado (`stub`). Hay que descomentarla, aplicar el cambio con `docker compose up -d notifications` y comprobar que `docker compose exec notifications printenv PUSH_PROVIDER` responde `fcm`. Sin este paso, ningún push llega al teléfono;
   - `ANTHROPIC_API_KEY` solo en el entorno de `voice` (el `.env` de la raíz), para la 7.6;
   - `EXPO_PUBLIC_API_URL` con la IP de la PC en la red local. En Windows, la red Wi-Fi tiene que estar como **Privada**: en una red Pública, el firewall bloquea Docker Desktop y el teléfono no llega al gateway (se verifica abriendo `http://<IP>:3000/health` en el navegador del teléfono).
3. El español descargado para el reconocimiento de voz.
4. Una persona y un acompañante de prueba vinculados, con remedios cargados.

## Checklists a correr (en este orden)
| # | Checklist | Dónde | Requiere | Resultado |
|---|---|---|---|---|
| 1 | Fase 3: app base, alarmas, sync, push | `apps/mobile/README.md` | Android | ☐ |
| 2 | Fase 5: voz | `apps/mobile/README.md` | Android 13+ | ☐ |
| 3 | Fase 6.3a: botón de ayuda | `apps/mobile/README.md` | Android | ☐ |
| 4 | Fase 6R.1: carga manual de presión (reemplaza al 6.3b de Health Connect). Los checklists del reloj (pulso y caídas, 6R.2 y 6R.3) se agregan acá cuando existan sus etapas | `apps/mobile/README.md` | Android, tensiómetro y app recompilada | ☐ |
| 4b | Fase 6R.2a: pulso en el reloj (Wear OS 6) | `apps/watch/README.md` | Galaxy Watch 4 con Wear OS 6 | ☐ |
| 4c | Fase 6R.2b: pulso del reloj al servidor | `apps/mobile/README.md` | Reloj, teléfono recompilado y cuenta de prueba | ☐ |
| 4d | Fase 6R.3b: detección de caídas en el reloj (calibración) | `apps/watch/README.md` | Galaxy Watch 4 y un colchón | ☐ |
| 4e | Fase 6R.4b: caídas del reloj con la app del teléfono cerrada | `apps/mobile/README.md` | Reloj, teléfono recompilado, cuenta de prueba y el panel abierto | ☐ |
| 4f | Fase 6R.5: presión automática desde el reloj (Samsung Health Data SDK) | `apps/mobile/README.md` | A52, Galaxy Watch 4 calibrado y modo desarrollador de lectura | ☐ |
| 4g | Fase 6R.6: recordatorio de medición de presión | `apps/mobile/README.md` | Android | ☐ |
| 4h | Fase 6U: ubicación del teléfono. Primero la prueba de confiabilidad con la app cerrada (6U.4a, escenarios E1 a E7 con `scripts/prueba-ubicacion.mjs`), que decide entre el receptor Expo y el nativo (U7). Después, los pasos 7 a 10 de la app y el checklist 6U.5 del panel | `apps/mobile/README.md` y `apps/web/README.md` | A52 recompilado con FCM, cuenta de prueba de la persona y dos acompañantes (`gestion_completa` y `lectura`), y `adb` para el Doze forzado | ☐ |
| 5 | Fase 6.4: salud en el panel (con lecturas reales cargadas a mano) | `apps/web/README.md` | Navegador | ☐ |
| 6 | Fase 7.6: asistente con la clave real | `apps/mobile/README.md` | Android y la clave | ☐ |
| 7 | Fase 8.1: tamaño y contraste | `apps/mobile/README.md` | Android | ☐ |
| 8 | Fase 8.2b: sesión de estudio del piloto | `apps/mobile/README.md` | Android y el código del piloto | ☐ |
| 9 | Fase 8.3: nivel desde el panel | `apps/web/README.md` | Navegador y Android | ☐ |
| 10 | Cierre de la Fase 8: recorrido en los 3 niveles | `apps/mobile/README.md` | Android | ☐ |

La 6.4 y la 8.3 se corren en el navegador, pero entran acá porque dependen de datos que genera el teléfono.

## Registro de la corrida (completar)
- **Fecha:** 2026-11-11 (inicio)
- **Teléfono (modelo y versión de Android):** Samsung Galaxy A52 (SM-A525M), Android 13, por depuración inalámbrica. El 2026-11-12 reemplazó al Galaxy A55 5G (SM-A556E, Android 16): en el A55, la presión del reloj no llegaba a Samsung Health (ver `docs/decision-fase6.md` §13).
- **Reloj (modelo y versión de Wear OS):**
- **Commit de la compilación:**
- **Fallas encontradas:** cada una con su checklist y su número de paso. Se corrige en un commit que la referencie y **se vuelve a correr el checklist completo** afectado.
- **Capturas para el anexo:** "Hoy" en los 3 niveles (cierre de la Fase 8).

## Criterio de "en verde"
- La fila 4h registra además, por escenario, el resumen y las líneas CSV del script, y la decisión Expo/nativo. Hasta que se corra, la ubicación con la app cerrada está **implementada pero no medida** (`docs/fase-6u-ubicacion.md` §7).
- Las 17 filas de la tabla (1 a 10, más 4b a 4h) pasan en la misma compilación, o en una posterior que solo corrige fallas encontradas acá.
- Un paso que no se pudo correr (por ejemplo, sin reloj) se anota como **no ejecutado**, con el motivo, y no cuenta como verde. Seguir sin él es una decisión explícita de Ignacio, que se registra acá.
- Cuando todo esté en verde, se anota en CLAUDE.md y recién ahí se propone el plan de la Fase 9.
