#!/usr/bin/env bash
set -euo pipefail

: "${PGHOST:?Missing PGHOST secret}"
: "${PGPORT:?Missing PGPORT secret}"
: "${PGDATABASE:?Missing PGDATABASE secret}"
: "${PGUSER:?Missing PGUSER secret}"
: "${PGPASSWORD:?Missing PGPASSWORD secret}"
: "${AGE_RECIPIENT:?Missing BACKUP_AGE_RECIPIENT repository variable}"
: "${BACKUP_LABEL:?Missing backup label}"

if [[ "$BACKUP_LABEL" != "production" && "$BACKUP_LABEL" != "staging" ]]; then
  echo "Unsupported backup label" >&2
  exit 2
fi

if [[ "$AGE_RECIPIENT" != age1* ]]; then
  echo "AGE_RECIPIENT must be an age public recipient (age1...)" >&2
  exit 2
fi

umask 077
tmp_dir="$(mktemp -d)"
out_dir="${GITHUB_WORKSPACE:-$PWD}/backup-out"
mkdir -p "$out_dir"
trap 'rm -rf "$tmp_dir"' EXIT

dump_file="$tmp_dir/tony8-${BACKUP_LABEL}.dump"
encrypted_file="$out_dir/tony8-${BACKUP_LABEL}.dump.age"

pg_dump \
  --format=custom \
  --compress=9 \
  --no-owner \
  --file="$dump_file"

age --encrypt \
  --recipient "$AGE_RECIPIENT" \
  --output "$encrypted_file" \
  "$dump_file"

(
  cd "$out_dir"
  sha256sum "tony8-${BACKUP_LABEL}.dump.age" > "tony8-${BACKUP_LABEL}.dump.age.sha256"
)

{
  printf 'backup_label=%s\n' "$BACKUP_LABEL"
  printf 'created_at_utc=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  printf 'repository_commit=%s\n' "${GITHUB_SHA:-unknown}"
  printf 'pg_dump_version=%s\n' "$(pg_dump --version)"
  printf 'database_server_version=%s\n' "$(psql -XAtqc 'show server_version')"
  printf 'format=PostgreSQL custom archive, compressed, no owner reassignment, ACLs preserved\n'
  printf 'encryption=age (recipient public key)\n'
} > "$out_dir/tony8-${BACKUP_LABEL}.metadata.txt"

rm -f "$dump_file"
test -s "$encrypted_file"
test -s "$out_dir/tony8-${BACKUP_LABEL}.dump.age.sha256"
