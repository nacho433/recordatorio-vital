-- Inicialización de la base de datos de Recordatorio Vital
-- Se ejecuta automáticamente al levantar el contenedor de PostgreSQL por primera vez.

-- Extensión para generar UUIDs
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Un esquema por servicio (separación lógica; referencias entre servicios por ID)
CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS reminders;
CREATE SCHEMA IF NOT EXISTS notifications;
CREATE SCHEMA IF NOT EXISTS prediction;
CREATE SCHEMA IF NOT EXISTS health;      -- aislado: recibe tratamiento reforzado de cifrado/acceso
CREATE SCHEMA IF NOT EXISTS voice;

-- Nota: las tablas concretas de cada esquema se crean con las migraciones
-- de cada servicio (Fase 1 del plan de desarrollo).
