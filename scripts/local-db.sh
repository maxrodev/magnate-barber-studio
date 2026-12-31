#!/usr/bin/env bash
# Base de datos local persistente para desarrollar sin Supabase.
#   bash scripts/local-db.sh start   → crea (si hace falta) y arranca en el puerto 55432
#   bash scripts/local-db.sh reset   → borra y vuelve a crear con datos de demo
#   bash scripts/local-db.sh stop
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
DATA="${LOCAL_PGDATA:-$ROOT/.localdb}"
PORT=55432
export PGHOST=/tmp PGPORT=$PORT PGUSER=postgres
RUN=""
if [ "$(id -u)" = "0" ]; then id pgtest >/dev/null 2>&1 || useradd -M pgtest; RUN="sudo -u pgtest"; fi
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d magnate_test)

create() {
  mkdir -p "$DATA"; [ -n "$RUN" ] && chown -R pgtest "$DATA"
  $RUN "$PGBIN/initdb" -D "$DATA" -U postgres -A trust --locale=C.UTF-8 >/dev/null
  start_only
  createdb magnate_test
  "${PSQL[@]}" -f "$ROOT/supabase/tests/00_local_supabase_shim.sql"
  for f in "$ROOT"/supabase/migrations/*.sql; do "${PSQL[@]}" -f "$f"; done
  "${PSQL[@]}" -f "$ROOT/supabase/seed.sql"
  "${PSQL[@]}" -f "$ROOT/supabase/tests/20_local_demo_users.sql"
  "${PSQL[@]}" -f "$ROOT/supabase/demo-data.sql"
  echo "✓ Base local lista: postgres://postgres@localhost:$PORT/magnate_test"
}
start_only() {
  $RUN "$PGBIN/pg_ctl" -D "$DATA" -o "-k /tmp -p $PORT -c listen_addresses=localhost" -l "$DATA/log" -w start >/dev/null
}
case "${1:-start}" in
  start) if [ -f "$DATA/PG_VERSION" ]; then start_only 2>/dev/null || true; echo "✓ En marcha en el puerto $PORT"; else create; fi ;;
  reset) $RUN "$PGBIN/pg_ctl" -D "$DATA" -m fast stop >/dev/null 2>&1 || true; rm -rf "$DATA"; create ;;
  demo) "${PSQL[@]}" -f "$ROOT/supabase/demo-data.sql"; echo "✓ Citas demo regeneradas alrededor de hoy" ;;
  stop) $RUN "$PGBIN/pg_ctl" -D "$DATA" -m fast stop ;;
  *) echo "Uso: $0 start|reset|demo|stop"; exit 1 ;;
esac
