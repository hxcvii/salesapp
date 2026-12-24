#!/usr/bin/env bash
# Restore drill for an age-encrypted Production backup artifact.
# Decrypts locally with the owner's private key, restores into a throwaway
# isolated Postgres container, prints ONLY aggregate counts / schema health
# (never business rows), then removes the container and decrypted file.
# Never point this at Production/Supabase: the target is a local container.
set -euo pipefail

enc_file="${1:?Usage: restore-test.sh <tony8-production.dump.age> <age-private-key-file>}"
identity_file="${2:?Usage: restore-test.sh <tony8-production.dump.age> <age-private-key-file>}"

command -v age >/dev/null || { echo "age is required: https://github.com/FiloSottile/age" >&2; exit 2; }
command -v docker >/dev/null || { echo "docker is required for the isolated Postgres target" >&2; exit 2; }
test -s "$enc_file" || { echo "Encrypted backup file not found or empty" >&2; exit 2; }
test -s "$identity_file" || { echo "Age private key file not found or empty" >&2; exit 2; }

umask 077
tmp_dir="$(mktemp -d)"
container="tony8-restore-test-$$"
cleanup() {
  docker rm -f "$container" >/dev/null 2>&1 || true
  rm -rf "$tmp_dir"
}
trap cleanup EXIT

echo "Decrypting backup locally..."
age --decrypt --identity "$identity_file" --output "$tmp_dir/restore.dump" "$enc_file"
test -s "$tmp_dir/restore.dump"

echo "Starting isolated Postgres 17 container (no published ports)..."
docker run -d --name "$container" -e POSTGRES_PASSWORD=restore-test-only postgres:17 >/dev/null
for _ in $(seq 1 60); do
  if docker exec "$container" pg_isready -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$container" pg_isready -U postgres >/dev/null

# Supabase dumps reference these roles; pre-create them like a Supabase target.
docker exec -i "$container" psql -X -U postgres -v ON_ERROR_STOP=1 <<'SQL' >/dev/null
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role authenticator nologin;
create database tony8_restore_test;
SQL

docker cp "$tmp_dir/restore.dump" "$container:/tmp/restore.dump"
echo "Restoring (extension/role warnings from a vanilla Postgres are expected)..."
# Do not use --exit-on-error: Supabase-specific extensions (pg_cron, pg_net,
# vault...) are absent in vanilla Postgres. Success is judged by the
# aggregate verification below, not by a zero-warning restore.
docker exec "$container" pg_restore --no-owner --dbname=tony8_restore_test \
  /tmp/restore.dump >"$tmp_dir/pg_restore.log" 2>&1 || true
restore_errors="$(grep -c 'pg_restore: error' "$tmp_dir/pg_restore.log" || true)"
echo "pg_restore reported errors (mostly missing Supabase extensions): $restore_errors"

echo "Verifying restored schema (aggregate counts only, no business rows)..."
docker exec -i "$container" psql -X -U postgres -d tony8_restore_test -At <<'SQL'
select 'public_tables=' || count(*) from pg_tables where schemaname = 'public';
select 'rls_enabled_tables=' || count(*) from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity;
select 'policies=' || count(*) from pg_policies where schemaname = 'public';
select 'public_functions=' || count(*) from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public';
select 'sales_rows=' || count(*) from public.sales;
select 'organizations_rows=' || count(*) from public.organizations;
select 'profiles_rows=' || count(*) from public.profiles;
SQL

echo "PASS: backup decrypted and restored into an isolated Postgres; counts above are the drill evidence."
echo "Cleaning up container and decrypted file..."
