#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=ops-env.sh
source "$ROOT/scripts/ops-env.sh"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_DIR="${BACKUP_DIR:-$ROOT/backups}"
COMPOSE_FILE="${COMPOSE_FILE:-$ROOT/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-$ROOT/.env.production}"
mkdir -p "$OUT_DIR"
FILE="$OUT_DIR/digital_playground_${STAMP}.sql.gz"

resolve_ops_target "$ROOT"

DUMP_FLAGS=(--no-owner --format=plain --clean --if-exists)

if [[ "$OPS_TARGET" == "compose" ]]; then
  load_env_file "$ENV_FILE"
  POSTGRES_USER="${POSTGRES_USER:-playground}"
  POSTGRES_DB="${POSTGRES_DB:-digital_playground}"
  require_db_ident "$POSTGRES_USER" "POSTGRES_USER"
  require_db_ident "$POSTGRES_DB" "POSTGRES_DB"
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T postgres \
    pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" "${DUMP_FLAGS[@]}" \
    | gzip > "$FILE"
elif [[ "$OPS_TARGET" == "local" ]]; then
  : "${DATABASE_URL:?DATABASE_URL is required for local backup}"
  pg_dump "${DUMP_FLAGS[@]}" "$DATABASE_URL" | gzip > "$FILE"
else
  echo "Unknown backup target: $OPS_TARGET" >&2
  exit 1
fi

echo "$FILE"
