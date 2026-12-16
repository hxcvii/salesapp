#!/usr/bin/env bash
set -euo pipefail

: "${PGHOST:?}"
: "${PGPORT:?}"
: "${PGDATABASE:?}"
: "${PGUSER:?}"
: "${PGPASSWORD:?}"

umask 077
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

psql -X -v ON_ERROR_STOP=1 -c "
  create table if not exists public.tony8_backup_fixture (
    id integer primary key,
    marker text not null
  );
  truncate public.tony8_backup_fixture;
  insert into public.tony8_backup_fixture(id, marker)
  values (1, 'encrypted-restore-roundtrip-ok');
"

create role authenticated nologin;
grant select on public.tony8_backup_fixture to authenticated;

pg_dump --format=custom --compress=9 --no-owner \
  --file="$tmp_dir/source.dump"

age-keygen -o "$tmp_dir/identity.txt" >/dev/null 2>&1
recipient="$(age-keygen -y "$tmp_dir/identity.txt")"

age --encrypt --recipient "$recipient" \
  --output "$tmp_dir/source.dump.age" "$tmp_dir/source.dump"

sha256sum "$tmp_dir/source.dump.age" > "$tmp_dir/source.dump.age.sha256"
(cd "$tmp_dir" && sha256sum --check source.dump.age.sha256)

age --decrypt --identity "$tmp_dir/identity.txt" \
  --output "$tmp_dir/restored.dump" "$tmp_dir/source.dump.age"

pg_restore --list "$tmp_dir/restored.dump" >/dev/null
createdb tony8_restore_roundtrip
-- Preserve the target's managed role catalog, then verify the dump restores ACLs.
create role authenticated nologin;
pg_restore --exit-on-error --no-owner \
  --dbname=tony8_restore_roundtrip "$tmp_dir/restored.dump"

actual="$(psql -XAt -d tony8_restore_roundtrip \
  -c "select marker from public.tony8_backup_fixture where id = 1")"

if [[ "$actual" != "encrypted-restore-roundtrip-ok" ]]; then
  echo "Restored fixture did not match expected value" >&2
  exit 1
fi

acl="$(psql -XAt -d tony8_restore_roundtrip -c "select has_table_privilege('authenticated','public.tony8_backup_fixture','select')")"
if [[ "$acl" != "t" ]]; then
  echo "Restored database did not preserve the authenticated SELECT grant" >&2
  exit 1
fi

echo "PASS: encrypted PostgreSQL backup, checksum, isolated restore, and ACL preservation"
