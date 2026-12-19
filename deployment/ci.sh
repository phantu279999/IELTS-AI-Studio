#!/usr/bin/env bash
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ! -f .env.production ]] || exit 1
bash deployment/init.sh learn.example.org admin@example.org
sed -i 's/^AUTH_PER_MINUTE=.*/AUTH_PER_MINUTE=2/' .env.production
source deployment/common.sh
project=learn-ci
trap 'dc down -v' EXIT
dc config --quiet
dc build backend frontend
dc run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
dc up -d --wait postgres redis
for i in 1 2; do dc run --rm -T --no-deps backend python -m app.migrate; done
dc up -d --wait --wait-timeout 150 backend frontend
dc exec -T backend python - <deployment/smoke.py
dc exec -T backend python - http://127.0.0.1:8000 <deployment/load.py
dc stop backend
snapshot
bash deployment/restore.sh "$(find backups -mindepth 1 -maxdepth 1 -type d -print -quit)" --rehearse
