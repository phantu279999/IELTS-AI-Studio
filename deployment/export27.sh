#!/usr/bin/env bash
# Run from the 27.1 directory with the original project and .env.
set -euo pipefail
umask 077
[[ -f docker-compose.yml && -f .env ]] || exit 1
old() { docker compose -f docker-compose.yml -p "${OLD_PROJECT:-projectlearnen}" "$@"; }
[[ -n $(old ps -q --status running backend) && -n $(old ps -q --status running postgres) ]] || exit 1
dir="backups/legacy-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p backups
mkdir "$dir.tmp"
trap 'old start backend' EXIT
old stop backend
old exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' >"$dir.tmp/db.dump"
old exec -T postgres pg_restore --list <"$dir.tmp/db.dump" >/dev/null
old run --rm --no-deps -T --entrypoint tar backend -C /app/storage -czf - audio tts >"$dir.tmp/media.tar.gz"
tar -tzf "$dir.tmp/media.tar.gz" >/dev/null
echo 27.1 >"$dir.tmp/release"
(cd "$dir.tmp" && sha256sum db.dump media.tar.gz release >SHA256SUMS)
mv "$dir.tmp" "$dir"
echo "$dir"
