#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
lock
dir=${1:?provide backup directory}
(cd "$dir" && sha256sum -c SHA256SUMS)
case "${2:-}" in
  --empty-production) [[ ! -f .ops/current ]] || { echo "Production already initialized"; exit 1; } ;;
  --rehearse) project="learn-restore-$(date +%s)-$$" ;;
  *) echo "Choose --rehearse or --empty-production"; exit 1 ;;
esac
if docker volume ls -q --filter "label=com.docker.compose.project=$project" | grep -q .; then
  echo "Refusing to overwrite existing volumes"; exit 1
fi
export RELEASE=restore
dc build backend
dc up -d --wait postgres redis
dc exec -T postgres pg_restore -U ielts -d ielts_db --no-owner --exit-on-error --single-transaction <"$dir/db.dump"
dc run --rm --no-deps -T --entrypoint tar backend -C /app/storage --no-same-owner --no-same-permissions -xzf - <"$dir/media.tar.gz"
dc run --rm --no-deps -T backend python -m app.migrate
dc exec -T postgres psql -U ielts -d ielts_db -v ON_ERROR_STOP=1 -c 'SELECT version_num FROM alembic_version; SELECT count(*) FROM users;'
if [[ "$project" == learn-restore-* ]]; then
  dc down -v
  echo "Restore rehearsal passed. Temporary volumes removed."
else
  echo "Restore complete. Run bash deployment/deploy.sh"
fi
