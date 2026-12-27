#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 backups/digital_playground_YYYYMMDDTHHMMSSZ.sql.gz" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=ops-env.sh
source "$ROOT/scripts/ops-env.sh"

DUMP="$1"
COMPOSE_FILE="${COMPOSE_FILE:-$ROOT/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-$ROOT/.env.production}"

if [[ ! -f "$DUMP" ]]; then
  echo "Dump not found: $DUMP" >&2
  exit 1
fi

resolve_ops_target "$ROOT"

recreate_database_sql() {
  local db="$1"
  cat <<SQL
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${db}' AND pid <> pg_backend_pid();
DROP DATABASE IF EXISTS "${db}";
CREATE DATABASE "${db}";
SQL
}

if [[ "$OPS_TARGET" == "compose" ]]; then
  load_env_file "$ENV_FILE"
  POSTGRES_USER="${POSTGRES_USER:-playground}"
  POSTGRES_DB="${POSTGRES_DB:-digital_playground}"
  require_db_ident "$POSTGRES_USER" "POSTGRES_USER"
  require_db_ident "$POSTGRES_DB" "POSTGRES_DB"
  recreate_database_sql "$POSTGRES_DB" | docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T postgres \
    psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1
  gzip -dc "$DUMP" | docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T postgres \
    psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1
elif [[ "$OPS_TARGET" == "local" ]]; then
  : "${DATABASE_URL:?DATABASE_URL is required for local restore}"
  DB_NAME="${DATABASE_URL##*/}"
  DB_NAME="${DB_NAME%%\?*}"
  ADMIN_URL="${DATABASE_URL%/*}/postgres"
  require_db_ident "$DB_NAME" "database name"
  recreate_database_sql "$DB_NAME" | psql "$ADMIN_URL" -v ON_ERROR_STOP=1
  gzip -dc "$DUMP" | psql "$DATABASE_URL" -v ON_ERROR_STOP=1
else
  echo "Unknown restore target: $OPS_TARGET" >&2
  exit 1
fi

echo "Restore completed. Run npm run ops:reconcile before opening traffic."
