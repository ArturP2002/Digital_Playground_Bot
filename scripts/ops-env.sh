# Shared helpers for backup/restore. Not meant to be executed directly.

load_env_file() {
  local file="$1"
  [[ -f "$file" ]] || return 0
  local line key value
  while IFS= read -r line || [[ -n "$line" ]]; do
    [[ "$line" =~ ^[[:space:]]*$ ]] && continue
    [[ "$line" =~ ^[[:space:]]*# ]] && continue
    key="${line%%=*}"
    value="${line#*=}"
    key="${key%"${key##*[![:space:]]}"}"
    key="${key#"${key%%[![:space:]]*}"}"
    if [[ "$value" =~ ^\".*\"$ ]]; then
      value="${value:1:${#value}-2}"
    elif [[ "$value" =~ ^\'.*\'$ ]]; then
      value="${value:1:${#value}-2}"
    fi
    export "$key=$value"
  done < "$file"
}

resolve_ops_target() {
  local root="$1"
  local requested="${BACKUP_TARGET:-${RESTORE_TARGET:-}}"
  if [[ -n "$requested" ]]; then
    OPS_TARGET="$requested"
    return
  fi
  if [[ -n "${DATABASE_URL:-}" ]]; then
    OPS_TARGET="local"
    return
  fi
  if [[ -f "$root/.env" ]]; then
    load_env_file "$root/.env"
    if [[ -n "${DATABASE_URL:-}" ]]; then
      OPS_TARGET="local"
      return
    fi
  fi
  if [[ -f "${ENV_FILE:-$root/.env.production}" && -f "${COMPOSE_FILE:-$root/docker-compose.prod.yml}" ]]; then
    OPS_TARGET="compose"
    return
  fi
  echo "DATABASE_URL is required for local backup/restore, or set BACKUP_TARGET=compose" >&2
  exit 1
}

require_db_ident() {
  local value="$1"
  local label="$2"
  if [[ ! "$value" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]]; then
    echo "Invalid $label: $value" >&2
    exit 1
  fi
}
