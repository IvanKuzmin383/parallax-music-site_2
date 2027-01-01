#!/bin/bash
set -euo pipefail
umask 077
cd /var/lib/parallax-pgdump
exec 9<.
flock -n 9 || { echo "Backup already running" >&2; exit 1; }
unset PGSERVICE PGSERVICEFILE PGHOSTADDR
export PGHOST=/var/run/postgresql PGPORT=5432 PGUSER=postgres
stamp=$(date -u +%Y%m%dT%H%M%SZ)
archive="parallax_prod-$stamp.dump"
part=$(mktemp .pgdump.XXXXXXXX)
trap 'rm -f -- "$part"' EXIT
pg_dump --no-password --format=custom --lock-wait-timeout=10s --file="$part" parallax_prod
pg_restore --list "$part" | awk '/ TABLE DATA public schema_migrations / {ok=1} END {exit !ok}'
pg_restore --no-owner --no-acl --file=/dev/null "$part"
# Publish on this filesystem without replacing a previous snapshot on a clock collision.
ln -T -- "$part" "$archive"
echo "Verified: $archive"
sha256sum -- "$archive"
# Prune complete snapshots only after a new successful export. Keep the two newest even after long downtime.
export LC_ALL=C
snapshots=()
for file in parallax_prod-????????T??????Z.dump; do
  if [[ -f "$file" && ! -L "$file" && "$file" =~ ^parallax_prod-[0-9]{8}T[0-9]{6}Z\.dump$ ]]; then
    snapshots+=("$file")
  fi
done
for ((i=0; i<${#snapshots[@]}-2; i++)); do
  find "./${snapshots[i]}" -maxdepth 0 -type f -mtime +13 -delete
done
