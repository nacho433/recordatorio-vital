# Recordatorio Vital

App de asistencia diaria para adultos mayores: recordatorios de medicación, citas y estudios; confirmación por voz o toque; predicción de olvidos con IA; monitoreo de presión arterial y detección de caídas con wearable; y panel web para cuidadores.

Tesina — Licenciatura en Sistemas de Información, Universidad Champagnat.

## Estructura del monorepo

```
recordatorio-vital/
├── CLAUDE.md              # Contexto del proyecto para desarrollar con Claude
├── docker-compose.yml     # Entorno de desarrollo local
├── db/init/               # Scripts de inicialización de la base (esquemas)
├── packages/shared/       # Backend: errores, validación, JWT, bus de eventos (CommonJS)
├── packages/client/       # Frontends: cliente API, sesión, validaciones (ESM, app + panel)
├── services/              # Microservicios
│   ├── gateway/           # API Gateway (Node/Express)      :3000
│   ├── auth/              # Usuarios y autenticación (Node)  :3001
│   ├── reminders/        # Recordatorios (Node)             :3002
│   ├── notifications/    # Notificaciones (Node)            :3003
│   ├── voice/            # Voz (Node)                        :3004
│   ├── reports/          # Reportes (Node)                   :3005
│   ├── prediction/       # IA de adherencia (Python/FastAPI) :8001
│   └── health/           # Salud + IA de presión (Python)    :8002
└── apps/
    ├── mobile/            # App React Native (adulto mayor)
    └── web/               # Panel web del cuidador (React + Vite)
```

## Requisitos

- Docker y Docker Compose
- Node.js 22 LTS y Python 3.11+ (para desarrollo fuera de contenedores)

## Arranque rápido

```bash
cp .env.example .env
docker-compose up --build
```

Verificá que cada servicio responda en `/health`, por ejemplo:

```bash
curl http://localhost:3000/health   # gateway
curl http://localhost:8001/health   # prediction
```

## Plan de desarrollo

El desarrollo avanza por fases (ver el plan de desarrollo del proyecto). Estás en la **Fase 0**: entorno y fundaciones. La siguiente es la **Fase 1**: crear las tablas de cada esquema con migraciones.
