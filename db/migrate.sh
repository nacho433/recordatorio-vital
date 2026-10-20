#!/bin/sh
# Aplica las migraciones de cada servicio, en orden. Cada servicio guarda su
# tabla de control (pgmigrations) dentro de su propio esquema.
set -e
for svc in auth reminders notifications voice; do
  echo "[migrate] $svc"
  npm run migrate --workspace "@rv/$svc" -- up
done

# health es un servicio Python: sus migraciones SQL se aplican con la misma herramienta
echo "[migrate] health"
./node_modules/.bin/node-pg-migrate --migrations-schema health --migrations-table pgmigrations \
  -m services/health/migrations up

# prediction (Python, Fase 7): mismas migraciones SQL con la misma herramienta
echo "[migrate] prediction"
./node_modules/.bin/node-pg-migrate --migrations-schema prediction --migrations-table pgmigrations \
  -m services/prediction/migrations up

# Usuario de base propio de health (solo su esquema), con contraseña de HEALTH_DB_PASSWORD
node db/rol-health.js
echo "[migrate] listo"
