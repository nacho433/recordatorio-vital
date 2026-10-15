#!/bin/sh
# Aplica las migraciones de cada servicio, en orden. Cada servicio guarda su
# tabla de control (pgmigrations) dentro de su propio esquema.
set -e
for svc in auth reminders notifications voice; do
  echo "[migrate] $svc"
  npm run migrate --workspace "@rv/$svc" -- up
done
echo "[migrate] listo"
