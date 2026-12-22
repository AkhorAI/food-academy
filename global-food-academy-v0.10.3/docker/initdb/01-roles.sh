#!/bin/sh
# Runs once on first DB start. Creates the least-privilege runtime role.
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<SQL
CREATE ROLE academy_app LOGIN PASSWORD '${APP_DB_PASSWORD}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT CONNECT ON DATABASE ${POSTGRES_DB} TO academy_app;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
SQL
