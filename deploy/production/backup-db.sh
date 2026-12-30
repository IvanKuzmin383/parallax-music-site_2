#!/bin/bash
set -euo pipefail
umask 077
cd /var/lib/parallax-pgdump
export PGHOST=/var/run/postgresql PGPORT=5432 PGUSER=postgres
stamp=$(date -u +%Y%m%dT%H%M%SZ)
archive="parallax_prod-$stamp.dump"
part=$(mktemp .pgdump.XXXXXXXX)
trap 'rm -f -- "$part"' EXIT
pg_dump --no-password --format=custom --lock-wait-timeout=10s --file="$part" parallax_prod
pg_restore --list "$part" | awk '/ TABLE DATA public schema_migrations / {ok=1} END {exit !ok}'
pg_restore --no-owner --no-acl --file=/dev/null "$part"
mv -- "$part" "$archive"
echo "Verified: $archive"
# Prune complete snapshots only after a new successful export. Keep the two newest even after long downtime.
find . -maxdepth 1 -type f -name 'parallax_prod-????????T??????Z.dump' -printf '%f\n' |
  LC_ALL=C sort -r | tail -n +3 |
  while IFS= read -r old; do
    [[ "$old" =~ ^parallax_prod-[0-9]{8}T[0-9]{6}Z\.dump$ ]] || exit 1
    find "./$old" -maxdepth 0 -type f -mtime +13 -delete
  done
