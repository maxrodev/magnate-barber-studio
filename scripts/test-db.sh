#!/usr/bin/env bash
# =====================================================================
# Prueba el esquema completo en un PostgreSQL local y desechable:
# migraciones + datos de demo + pruebas funcionales + carrera real
# entre dos reservas simultáneas.
# Uso: bash scripts/test-db.sh
# Requiere PostgreSQL 15+ con la extensión btree_gist (sin Docker).
# =====================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
WORK="$(mktemp -d)"
PORT="${PGPORT_TEST:-55432}"
export PGHOST="$WORK" PGPORT="$PORT" PGUSER=postgres PGDATABASE=magnate_test

cleanup() { "$PGBIN/pg_ctl" -D "$WORK/data" -m fast stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

# Si corre como root, Postgres necesita otro usuario del sistema
RUN=""
if [ "$(id -u)" = "0" ]; then
  id pgtest >/dev/null 2>&1 || useradd -M pgtest
  chown -R pgtest "$WORK"
  RUN="sudo -u pgtest"
  command -v sudo >/dev/null || RUN="su pgtest -s /bin/bash -c"
fi

echo "› Iniciando PostgreSQL temporal ($("$PGBIN/postgres" --version))"
$RUN "$PGBIN/initdb" -D "$WORK/data" -U postgres -A trust --locale=C.UTF-8 >/dev/null
$RUN "$PGBIN/pg_ctl" -D "$WORK/data" -o "-k $WORK -p $PORT -c listen_addresses=''" -l "$WORK/log" -w start >/dev/null
createdb magnate_test

PSQL=(psql -X -q -v ON_ERROR_STOP=1)

echo "› Capa de compatibilidad local (auth, roles)"
"${PSQL[@]}" -f "$ROOT/supabase/tests/00_local_supabase_shim.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "› Migración $(basename "$f")"
  "${PSQL[@]}" -f "$f"
done
echo "› Datos de demo"
"${PSQL[@]}" -f "$ROOT/supabase/seed.sql"

echo "› Pruebas funcionales y de permisos"
"${PSQL[@]}" -f "$ROOT/supabase/tests/10_booking_tests.sql" 2>&1 | sed -n 's/^.*NOTICE:  //p'

echo "› Carrera real: dos clientes piden el mismo horario a la vez"
SLOT=$("${PSQL[@]}" -At -c "select ((current_date + (8 - extract(isodow from current_date))::int) + time '16:00') at time zone 'America/Lima'")
CALL="select public_code from book_appointment('00000000-0000-4000-8000-00000000c001','00000000-0000-4000-8000-0000000000a2','$SLOT'"
# Cliente A: reserva y tarda 3 s en confirmar su transacción
( "${PSQL[@]}" -At -c "begin; $CALL,'Carrera A','900000101'); select pg_sleep(3); commit;" >"$WORK/a.out" 2>&1; echo $? >"$WORK/a.code" ) &
sleep 1
# Cliente B: llega mientras A aún no confirma. Ve el horario libre, pasa la
# revisión de disponibilidad y la restricción de exclusión lo detiene.
set +e
"${PSQL[@]}" -At -c "$CALL,'Carrera B','900000102')" >"$WORK/b.out" 2>&1
B_CODE=$?
set -e
wait
A_CODE=$(cat "$WORK/a.code")
TOTAL=$("${PSQL[@]}" -At -c "select count(*) from appointments where customer_note is null and starts_at = '$SLOT' and status <> 'cancelled'")
if [ "$A_CODE" = "0" ] && [ "$B_CODE" != "0" ] && grep -q SLOT_TAKEN "$WORK/b.out" && [ "$TOTAL" = "1" ]; then
  echo "OK T16 · A reservó; B recibió SLOT_TAKEN tras esperar a A; queda 1 sola cita en ese horario"
else
  echo "FALLÓ T16 · A=$A_CODE B=$B_CODE citas=$TOTAL"; cat "$WORK/a.out" "$WORK/b.out"; exit 1
fi

echo "› Ráfaga: 20 reservas simultáneas al mismo horario"
SLOT2=$("${PSQL[@]}" -At -c "select ((current_date + (8 - extract(isodow from current_date))::int + 1) + time '15:00') at time zone 'America/Lima'")
for i in $(seq 10 29); do
  "${PSQL[@]}" -At -c "select public_code from book_appointment('00000000-0000-4000-8000-00000000c001','00000000-0000-4000-8000-0000000000d1','$SLOT2','Rafaga $i','9000002$i')" >"$WORK/r$i.out" 2>&1 &
done
wait
OKS=$(grep -lE '^[A-Z2-9]{8}$' "$WORK"/r*.out | wc -l)
ROWS=$("${PSQL[@]}" -At -c "select count(*) from appointments where starts_at = '$SLOT2'")
if [ "$OKS" = "1" ] && [ "$ROWS" = "1" ]; then
  echo "OK T17 · de 20 intentos simultáneos, exactamente 1 obtuvo el horario"
else
  echo "FALLÓ T17 · éxitos=$OKS filas=$ROWS"; exit 1
fi

echo "✓ Todas las pruebas pasaron"
