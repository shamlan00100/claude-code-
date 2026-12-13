#!/usr/bin/env bash
# Local Postgres for migrations, seed and RLS tests — no Docker needed.
#   scripts/db.sh start   start (or create) the cluster on $PGPORT (default 54329)
#   scripts/db.sh reset   drop and recreate the database, apply shim + migrations + seed
#   scripts/db.sh stop
# Uses the Postgres binaries on this machine (16+). Data lives in $BOOTHS_PGDATA.
set -euo pipefail

PGPORT="${PGPORT:-54329}"
DATA="${BOOTHS_PGDATA:-${TMPDIR:-/tmp}/booths-pg}"
DB="${PGDATABASE:-booths}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

BIN="$(pg_config --bindir 2>/dev/null || true)"
if [[ -z "$BIN" || ! -x "$BIN/initdb" ]]; then
  BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"
fi
[[ -x "$BIN/initdb" ]] || { echo "Postgres binaries not found (install postgresql 16+)"; exit 1; }

# initdb refuses to run as root; use the postgres user when we are root.
as_pg() {
  if [[ "$(id -u)" == "0" ]]; then runuser -u postgres -- "$@"; else "$@"; fi
}

psql_db() { psql -v ON_ERROR_STOP=1 -q -h 127.0.0.1 -p "$PGPORT" -U postgres "$@"; }

start() {
  if [[ ! -d "$DATA" ]]; then
    mkdir -p "$DATA"
    [[ "$(id -u)" == "0" ]] && chown postgres "$DATA"
    as_pg "$BIN/initdb" -D "$DATA" -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 >/dev/null
  fi
  if ! as_pg "$BIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1; then
    as_pg "$BIN/pg_ctl" -D "$DATA" -o "-p $PGPORT -k /tmp -c listen_addresses=127.0.0.1" -l "$DATA/server.log" -w start >/dev/null
  fi
  echo "postgres on 127.0.0.1:$PGPORT ($DATA)"
}

reset() {
  start
  psql_db -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB"
  psql_db -d "$DB" -f "$ROOT/supabase/tests/auth-shim.sql"
  for f in "$ROOT"/supabase/migrations/*.sql; do
    psql_db -d "$DB" -f "$f"
  done
  psql_db -d "$DB" -f "$ROOT/supabase/seed.sql"
  echo "database $DB reset: shim + $(ls "$ROOT"/supabase/migrations/*.sql | wc -l) migrations + seed"
}

stop() { as_pg "$BIN/pg_ctl" -D "$DATA" stop >/dev/null && echo stopped; }

case "${1:-}" in
  start) start ;;
  reset) reset ;;
  stop) stop ;;
  *) echo "usage: $0 start|reset|stop"; exit 1 ;;
esac
