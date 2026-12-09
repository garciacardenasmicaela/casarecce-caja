#!/usr/bin/env bash
# Crea una base local nueva, aplica todas las migraciones y corre las pruebas.
# Uso: ./correr.sh [carpeta de migraciones de la web]
# Variables de psql (PGHOST, PGPORT, PGUSER) se toman del entorno.
set -euo pipefail
cd "$(dirname "$0")"
WEB="${1:-../../../Casarecce-web/supabase/migrations}"
BASE=caja_prueba_$$
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"

psql -q -d postgres -c "create database $BASE" >/dev/null
trap 'psql -q -d postgres -c "drop database if exists $BASE" >/dev/null' EXIT
P="psql -q -v ON_ERROR_STOP=1 -d $BASE"

$P -f 00_simulacion_supabase.sql 2>&1 | grep -v "already exists" || true
for f in "$WEB"/*.sql ../migrations/*.sql; do
  # pg_cron y pg_net no existen en un PostgreSQL común: 00_simulacion los imita
  sed -E '/create extension (if not exists )?pg_(cron|net)/d' "$f" | $P >/dev/null
done
$P -At -f pruebas.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  //'
