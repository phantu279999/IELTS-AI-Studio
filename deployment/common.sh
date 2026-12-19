#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd "$(dirname "${BASH_SOURCE[0]}")/.."
export PATH="/usr/local/bin:/usr/bin:/bin:$PATH"
[[ -f .env.production ]] || { echo "Run deployment/init.sh first" >&2; exit 1; }
chmod 600 .env.production
mkdir -p .ops backups
project=projectlearnen-prod
domain=$(sed -n 's/^DOMAIN=//p' .env.production)
[[ "$domain" =~ ^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}$ ]] || exit 2
export RELEASE=$(cat .ops/current 2>/dev/null || echo manual)
dc() { docker compose --project-name "$project" --env-file .env.production -f docker-compose.prod.yml "$@"; }
lock() { exec 9>.ops/lock; flock -n 9 || { echo "Maintenance in progress"; exit 1; }; }
probe() {
  curl -fsS --max-time 8 "https://$domain/api/v1/ready" | grep -q '"ready"' &&
  curl -fsS --max-time 8 "https://$domain/login" >/dev/null
}
snapshot() {
  local dir="backups/$(date -u +%Y%m%dT%H%M%SZ)-$$"
  mkdir "$dir.tmp"
  dc exec -T postgres pg_dump -U ielts -d ielts_db -Fc >"$dir.tmp/db.dump"
  dc exec -T postgres pg_restore --list <"$dir.tmp/db.dump" >/dev/null
  dc run --rm -T --no-deps --entrypoint tar backend -C /app/storage -czf - audio tts >"$dir.tmp/media.tar.gz"
  tar -tzf "$dir.tmp/media.tar.gz" >/dev/null
  echo "${1:-$RELEASE}" >"$dir.tmp/release"
  (cd "$dir.tmp" && sha256sum db.dump media.tar.gz release >SHA256SUMS)
  mv "$dir.tmp" "$dir"
  echo "Backup $dir"
}
launch() {
  dc up -d --no-build --wait --wait-timeout 150 backend frontend
  dc up -d --no-build --force-recreate --no-deps caddy
  for attempt in {1..18}; do
    if probe; then return 0; fi
    sleep 5
  done
  return 1
}
