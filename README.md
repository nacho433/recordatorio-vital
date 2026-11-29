# Recordatorio Vital

Sistema de asistencia diaria para adultos mayores. Recuerda la toma de medicamentos y las citas médicas, permite confirmar por voz o con un toque, anticipa olvidos con un modelo de adherencia, registra la presión arterial, detecta caídas con un reloj inteligente y mantiene informado al acompañante con un panel web en tiempo real.

Es el **prototipo de factibilidad técnica** de la tesina de la Licenciatura en Sistemas de Información de la Universidad Champagnat (Ignacio Javier Nuñez, 2026). La tesina sostiene que es técnicamente factible construir este sistema con los recursos de un desarrollador único y dispositivos de consumo; **no** sostiene que el sistema mejore la adherencia de personas reales, algo que queda para un piloto (ver [Alcance y límites](#alcance-y-límites)).

**Videos de demostración:** [carpeta en Google Drive](https://drive.google.com/drive/folders/1uzFAVegSMC9vR0b7OyTAxKf8FNzhHLfr?usp=sharing)

---

## Contenido

1. [Qué es](#qué-es)
2. [Arquitectura](#arquitectura)
3. [Requisitos y cómo levantarlo](#requisitos-y-cómo-levantarlo)
4. [Estructura del repositorio](#estructura-del-repositorio)
5. [Cómo correr las pruebas](#cómo-correr-las-pruebas)
6. [Reproducir los números de la tesina](#reproducir-los-números-de-la-tesina)
7. [Alcance y límites](#alcance-y-límites)
8. [Desarrollo asistido por IA](#desarrollo-asistido-por-ia)
9. [Video](#video)

---

## Qué es

El sistema tiene tres clientes y un backend:

- **Aplicación móvil** (Android, React Native con Expo), para la persona mayor:
  - recordatorios de remedios y de controles de presión que suenan como **alarma** y funcionan **sin conexión**, y avisos de citas;
  - confirmación con un toque o con la voz, y agenda de remedios y turnos con la voz;
  - botón "Necesito ayuda";
  - carga manual de la presión;
  - asistente conversacional;
  - tres niveles de tamaño y contraste.
- **Panel web** (React + Vite), para el acompañante: estado del día en tiempo real, gestión remota con permisos, reportes de adherencia, sección de salud y ubicación del teléfono a pedido, con consentimiento.
- **Aplicación del reloj** (Wear OS, Kotlin), en un Galaxy Watch: pulso a demanda y detección de caídas con el acelerómetro.
- **Backend** de microservicios, con un gateway como entrada única.

Reglas de diseño que el código respeta y las pruebas verifican:

- **El sistema nunca diagnostica.** No sugiere dosis ni interpreta valores; la tendencia de la presión solo sugiere consultarlo con un profesional, y el asistente deriva toda consulta médica.
- **Los recordatorios funcionan sin conexión:** se programan en el teléfono.
- **Los datos de salud están aislados y cifrados** (AES-256-GCM) en su propio esquema, con un usuario de base propio.
- **La presión del reloj se registra pero no se evalúa:** la alerta de tendencia usa solo mediciones con brazalete.

## Arquitectura

El diagrama completo, con los clientes, los servicios, el bus y el tipo de cada camino de comunicación, es la **Figura 1 de la tesina** ("Arquitectura del sistema", capítulo de desarrollo).

Microservicios sobre una única instancia de PostgreSQL, **con un esquema por servicio**; entre servicios no hay claves foráneas, solo identificadores. Tres formas de comunicación:

- **REST** por el gateway, cuando el cliente necesita una respuesta inmediata;
- **bus de eventos** sobre Redis Streams, para desacoplar los servicios (catálogo en [`packages/shared/src/events.js`](packages/shared/src/events.js));
- **tiempo real** con Socket.IO en el gateway, para el panel.

| Servicio | Tecnología | Puerto en la PC | Responsabilidad |
|---|---|---|---|
| `gateway` | Node / Express | 3000 | Entrada única, verificación del JWT, control de acceso, tiempo real |
| `auth` | Node / Express | 3001 | Usuarios, roles, vínculos de acompañamiento, permisos, perfiles de accesibilidad |
| `reminders` | Node / Express | 3002 | Remedios, horarios, citas y controles de presión; generación de recordatorios |
| `notifications` | Node / Express | 3003 | Push (Firebase), registro de envíos y escalamiento de avisos |
| `voice` | Node / Express | 3004 | Registro de las interacciones por voz y proxy del asistente (API de Claude) |
| `reports` | Node / Express | 3005 | Métricas de adherencia para el panel (sin tablas propias) |
| `prediction` | Python / FastAPI | 8001 | Modelo de adherencia y alerta proactiva |
| `health` | Python / FastAPI | 8002 | Presión, pulso, caídas, ubicación; tendencia de la presión; cifrado |

"Puerto en la PC" es el que publica el compose. Dentro de la red del compose, los dos servicios Python escuchan en el 8000 (el gateway los llama `health:8000` y `prediction:8000`). PostgreSQL queda en `localhost:5432` y Redis en `localhost:6380`.

El reconocimiento y la síntesis de voz corren **en el teléfono**; el motor de accesibilidad, también. La clave de la API de Claude vive solo en el servicio `voice`, nunca en el dispositivo.

Documentación de diseño por fase en [`docs/`](docs/) (por ejemplo, [`docs/fase-7-ia.md`](docs/fase-7-ia.md) y [`docs/fase-6u-ubicacion.md`](docs/fase-6u-ubicacion.md)); cada servicio documenta sus endpoints en su propio `README.md`.

## Requisitos y cómo levantarlo

### Backend y panel (cualquier sistema operativo)

Requisitos: **Docker** con Docker Compose v2 y **Node.js 22 LTS**.

```bash
cp .env.example .env              # valores de desarrollo local; ver los comentarios del archivo
docker compose up -d --build      # PostgreSQL, Redis, migraciones y los 8 servicios
curl http://localhost:3000/health # {"service":"gateway","status":"ok"}
```

Las migraciones las aplica el servicio `migrate` del compose al arrancar. Si `reminders` arranca antes de que `auth` responda, la primera generación de recordatorios falla y se reintenta en el próximo ciclo; para forzarla, `docker compose restart reminders`.

Para entrenar el modelo de adherencia (lo necesitan la alerta proactiva y el guion de IA):

```bash
docker compose run --rm prediction python -m app.ml.entrenar
```

El panel web, desde la raíz:

```bash
npm install
npm run dev -w @rv/web            # http://localhost:5173
```

### Aplicación móvil (Android)

Requisitos: Node 22, Android SDK, **JDK 21** y un teléfono con **Android 13 o superior** (la voz lo exige) en la misma red que la PC. La app sincroniza contra el backend de la PC, así que **los contenedores tienen que estar levantados**.

```bash
cd apps/mobile
npm install
cp .env.example .env              # EXPO_PUBLIC_API_URL con la IP de la PC en la red local
```

La compilación en **Windows** tiene problemas conocidos de entorno (rutas de más de 260 caracteres, JDK) y se hace con un único script, documentado en [`apps/mobile/README.md`](apps/mobile/README.md) ("Compilar en Windows"):

```bash
npm run android:compilar          # desde apps/mobile, con: subst R: <raíz del repo>
```

Funciones con requisitos propios (la app compila y funciona sin ellas):

- **Push real:** un proyecto de Firebase, `google-services.json` en `apps/mobile/`, la cuenta de servicio en `secrets/firebase-service-account.json` y `PUSH_PROVIDER=fcm` en `.env`. Sin eso se usa un proveedor simulado.
- **Asistente conversacional:** `ANTHROPIC_API_KEY` en `.env`. Sin clave, el asistente responde "no disponible" y el filtro de emergencias y consultas médicas sigue funcionando.
- **Presión automática del reloj:** un Samsung Galaxy con Samsung Health, un Galaxy Watch con Samsung Health Monitor y el `.aar` del Samsung Health Data SDK, que **no se incluye** en el repositorio hasta revisar su licencia (ver [`apps/mobile/README.md`](apps/mobile/README.md)).
- **Sesión de estudio del piloto:** `EXPO_PUBLIC_CODIGO_PILOTO` en `apps/mobile/.env` (ver [`docs/instrumento-piloto.md`](docs/instrumento-piloto.md)).

### Aplicación del reloj

Requisitos: un Galaxy Watch con **Wear OS 6** y Android Studio (compila con el JDK que trae). Compilación, instalación y checklist en [`apps/watch/README.md`](apps/watch/README.md).

## Estructura del repositorio

```
recordatorio-vital/
├── services/              # Microservicios (ver la tabla de arquitectura)
│   ├── gateway/ auth/ reminders/ notifications/ voice/ reports/   # Node
│   └── prediction/ health/                                        # Python
├── packages/
│   ├── shared/            # Backend: errores, validación, JWT, bus de eventos
│   └── client/            # Clientes: API, sesión, validaciones, intérpretes de voz (app y panel)
├── apps/
│   ├── mobile/            # App Android (Expo); módulos nativos en modules/ (alarmas, reloj, Samsung)
│   ├── web/               # Panel del acompañante (React + Vite)
│   └── watch/             # App del reloj (Kotlin, Wear OS)
├── contratos/datalayer/   # Contratos de los mensajes reloj → teléfono, verificados por los dos lados
├── db/                    # Esquemas iniciales y el job de migraciones
├── scripts/               # Guiones de punta a punta (e2e-*)
├── docs/                  # Planes y decisiones de cada fase, informe del modelo, línea base
├── docker-compose.yml
└── CLAUDE.md              # Carta del proyecto para el desarrollo asistido por IA
```

## Cómo correr las pruebas

Con el backend levantado (`docker compose up -d`). Las pruebas de los servicios usan PostgreSQL y Redis reales, en una base de prueba propia (`recordatorio_vital_test`) que crean ellas mismas.

Todos los comandos de esta sección, juntos, forman la **corrida de verificación** de la tesina: 1301 pruebas en el registro `2df2543` (Tabla 8). Cómo repetirla exactamente se explica en [Reproducir los números de la tesina](#reproducir-los-números-de-la-tesina).

| Qué | Comando (desde la raíz) | Herramienta |
|---|---|---|
| Servicios Node, paquetes compartidos y panel | `npm test` | node:test y Vitest |
| Servicio de salud | `npm run test:health` | pytest, en Docker |
| Servicio de predicción | `npm run test:prediction` | pytest, en Docker |
| Aplicación móvil | `cd apps/mobile && npm test` | Jest |
| Contrato de la app con el backend real | `cd apps/mobile && npm run test:contrato` | Jest |
| Aplicación del reloj | `cd apps/watch && ./gradlew :app:testDebugUnitTest` | JUnit |
| Módulos nativos de la app (Windows) | `cd apps/mobile && npm run android:test-nativo` | JUnit |

Guiones de punta a punta, contra el entorno levantado:

```bash
bash scripts/e2e-fase2.sh
bash scripts/e2e-salud.sh
bash scripts/e2e-ia.sh            # requiere el modelo entrenado
node scripts/e2e-tiempo-real.mjs
node scripts/e2e-ubicacion.mjs
```

## Reproducir los números de la tesina

Cada número cuantitativo de la tesina se regenera desde el repositorio. Los registros (`commit`) indican la versión exacta del código.

### Corrida de verificación: 1301 pruebas (Tabla 8 y Tabla 9)

- **Registro:** `2df2543`, corrida del 25 de noviembre de 2026.
- **Cómo:** los mismos comandos de la sección anterior, en este orden:
  1. `docker compose up -d --build` (y otra vez `docker compose up -d`, porque reconstruir puede reiniciar PostgreSQL);
  2. `npm test`, `npm run test:health` y `npm run test:prediction`;
  3. las pruebas de la app, el contrato, el reloj y los módulos nativos;
  4. los cinco guiones de punta a punta.
- **Para obtener exactamente 1301:** `git checkout 2df2543`. La versión actual tiene **más** pruebas, porque se agregaron después: las del bootstrap del modelo y las de la sincronización después de agendar.
- **Entorno de esa corrida:** push real (`PUSH_PROVIDER=fcm`) y la clave del modelo configurada en `voice`. Sin la clave, el guion de IA verifica el filtro sin llamar al modelo; con el proveedor simulado, los avisos del guion de la Fase 2 quedan como enviados en lugar de fallidos. Las cantidades de pruebas no dependen de eso.

### Modelo de adherencia, con los intervalos por bootstrap (Tabla 10)

- **Registro:** `42748e5` (bootstrap a nivel de persona) y `5f2a272` (informe sin el log de compilación; el contenido no cambia).
- **Cómo:** el entrenamiento es determinista (semilla 20261020), así que regenera el informe versionado sin diferencias:

  ```bash
  docker compose build prediction
  docker compose run --rm prediction python -m app.ml.entrenar --sin-registro --informe - > informe.md
  diff informe.md docs/fase-7-informe-modelo.md     # sin diferencias
  ```

  `--sin-registro` evita escribir en `prediction.model_registry`. Si se usa una imagen vieja (sin `docker compose build`), el informe sale sin la sección de intervalos.
- **Qué contiene** [`docs/fase-7-informe-modelo.md`](docs/fase-7-informe-modelo.md):
  - la división por persona (700, 150 y 150 personas);
  - las métricas de prueba de los cuatro candidatos;
  - los IC95 % por bootstrap a nivel de persona: 2000 réplicas, percentiles, con el corte fijo;
  - las diferencias pareadas;
  - el Brier y la recalibración de Platt;
  - los coeficientes (Tabla 11).

### Tendencia de la presión (Tabla 12)

- **Registro:** `dcae781`, semilla 20261119.
- **Cómo:** la simulación usa el algoritmo real del servicio `health` y no necesita la base:

  ```bash
  docker compose --profile test run --rm --no-deps health-test python -m app.simulacion_tendencia
  ```

  Imprime, para cada escenario, las alertas sobre 1000 series con los pisos de 1,5 y 2,0 (por ejemplo, `+8 mmHg | 796/1000 = 79.6 %`).
- **Variante:** con `--desplazar ambas`, se desplazan la máxima y la mínima (el 96,0 % que cita el texto).
- **Intervalos:** los IC95 % de Wilson de la tabla son una función cerrada de esos conteos (k sobre 1000) y no requieren volver a simular.

### Detector de caídas (Tablas 13 y 14)

- Los escenarios sintéticos son pruebas de la app del reloj: `cd apps/watch && ./gradlew :app:testDebugUnitTest`.
- La tabla de escenarios está en [`apps/watch/README.md`](apps/watch/README.md).

### Línea base en dispositivo (Tablas 15 y 16)

**No se reproduce con un comando.** Es una verificación manual:

- la ejecutó el autor entre el 20 y el 24 de noviembre de 2026, en un Galaxy A52 (Android 13) y un Galaxy Watch 4 (Wear OS 6), con una sola compilación;
- siguió los checklists de cada fase, en `apps/mobile/README.md`, `apps/web/README.md` y `apps/watch/README.md`;
- cada lista se ejecutó una vez, y los pasos que fallaron se corrigieron con sus pruebas y se repitieron hasta pasar.

El registro de las 17 filas, las 15 fallas encontradas, sus correcciones y los pasos no ejecutados está en [`docs/requisito-fase-9-linea-base-dispositivo.md`](docs/requisito-fase-9-linea-base-dispositivo.md). Repetirla requiere el mismo tipo de equipo.

## Alcance y límites

- **Prototipo de factibilidad técnica.** Las métricas del modelo y de la tendencia se obtuvieron con **datos sintéticos**: muestran que el método es viable, no que el sistema prediga los olvidos de personas reales.
- **No se evaluó con usuarios.** No hubo pruebas con personas mayores ni con acompañantes: la facilidad de uso, la utilidad del motor de accesibilidad y el efecto sobre la adherencia quedan para un piloto. La app trae el instrumento para medirlo, pero no se usó con participantes.
- **Corre solo en local.** No hay despliegue: el backend corre con Docker en la PC del desarrollador, y la app se conecta a ella por la red local. El despliegue en la nube es la fase siguiente, no realizada.
- **Solo Android.** No hay versión de iOS; las caídas y el pulso requieren un Galaxy Watch con Wear OS, y la presión automática, el ecosistema Samsung.
- **El aislamiento de la base de datos de salud es todavía parcial.** El esquema `health` corre en la misma instancia de PostgreSQL que los demás y tiene su propio usuario de base, que no puede leer los otros esquemas. Pero los demás servicios comparten un usuario con permisos amplios, que podría acceder al esquema de salud. Hasta que haya un usuario por servicio, lo que protege esos datos es el cifrado, no el aislamiento.
- **Verificado en un solo equipo:** un Galaxy A52 y un Galaxy Watch 4, por el propio autor.
- **El detector de caídas es un prototipo:** calibrado con caídas simuladas sobre un colchón, apunta a caídas duras, puede perder caídas lentas y dio falsas alarmas con golpes fuertes de la mano. **No es un dispositivo médico.**
- **La ubicación del teléfono es de mejor esfuerzo** con la app cerrada, con la última posición conocida como respaldo. No puede ser el único resguardo de una persona que deambula.
- **No es un dispositivo médico.** La presión del reloj la mide una función de Samsung; la app la registra y la muestra, pero no la interpreta.
- **Secretos.** El repositorio no contiene claves reales. Los valores de los `.env.example` son de desarrollo local, incluida la clave de cifrado de `services/health/.env.example`, que es solo para desarrollo: cualquier entorno real necesita claves propias, fuera del repositorio.

## Desarrollo asistido por IA

El sistema se construyó junto con una herramienta de IA, **Claude Code** (Anthropic), usada como agente de programación **bajo la dirección del autor**. La herramienta no es autora del trabajo: el autor fijó los objetivos, las reglas y el modelo de datos, decidió cada etapa y responde por el resultado. La metodología está declarada en la tesina (sección "Agentes de IA en la Metodología de Desarrollo"):

- [`CLAUDE.md`](CLAUDE.md) es la carta del proyecto: fija las reglas que no se negocian, el modelo de datos, las convenciones y el plan de fases.
- Se trabajó por fases y pasos chicos: el agente proponía el enfoque, el autor lo aprobaba o lo corregía, y cada etapa se cerraba con sus pruebas en verde y un commit.
- Los planes aprobados quedaron en [`docs/`](docs/).
- El modelo de datos de cada fase y las decisiones de diseño las definió el autor; el agente no improvisó columnas ni reglas.
- La participación del agente quedó registrada en el historial de versiones: desde la Fase 2 (8 de octubre de 2026), los commits llevan la línea `Co-Authored-By: Claude`. Los cuatro primeros, de las fases 0 y 1, no la llevan. Esa línea es la convención de git para dejar constancia de que la herramienta intervino; no le atribuye la autoría del trabajo.
- La verificación en dispositivo la hizo el autor.

## Video

Los videos del flujo operativo, grabados en el Galaxy A52, el Galaxy Watch 4 y el panel web con datos de prueba, están en esta [carpeta de Google Drive](https://drive.google.com/drive/folders/1uzFAVegSMC9vR0b7OyTAxKf8FNzhHLfr?usp=sharing).

---

Licencia MIT (ver [`LICENSE`](LICENSE)). No cubre el SDK de Samsung, que no se incluye en el repositorio.
