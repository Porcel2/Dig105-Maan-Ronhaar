#!/usr/bin/env bash
# Runs the migrations, seed and security tests against a throwaway local PostgreSQL 15+.
# Usage: bash supabase/tests/run_local.sh   (needs psql, initdb and pg_ctl on PATH)
set -euo pipefail
cd "$(dirname "$0")/.."
DIR=$(mktemp -d); PORT=54329
initdb -D "$DIR/d" -A trust >/dev/null
pg_ctl -D "$DIR/d" -o "-k $DIR -p $PORT -c listen_addresses= -c wal_level=logical" -l "$DIR/log" start >/dev/null
trap 'pg_ctl -D "$DIR/d" stop >/dev/null; rm -rf "$DIR"' EXIT
run() { psql -h "$DIR" -p $PORT -d postgres -v ON_ERROR_STOP=1 -q -f "$1" >/dev/null; }
run tests/local_stub.sql
run migrations/20261204120000_schema.sql
run migrations/20261204120100_security.sql
run seed.sql
psql -h "$DIR" -p $PORT -d postgres -q -f tests/rls_test.sql | grep -v '^$'
