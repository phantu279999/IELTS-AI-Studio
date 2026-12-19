#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
lock
bash deployment/preflight.sh
old=$RELEASE
export RELEASE="$(date -u +%Y%m%d%H%M%S)-$$"
dc config --quiet
dc build --pull backend frontend
dc run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
dc up -d --wait postgres redis
recover() {
  trap - ERR
  if [[ "$old" != manual ]]; then
    echo "Deployment failed. Returning to $old without downgrading database." >&2
    export RELEASE="$old"
    launch
  else
    dc stop frontend backend caddy
  fi
  exit 1
}
trap recover ERR
dc stop backend
if [[ "$old" != manual ]] || [[ $(dc exec -T postgres psql -U ielts -d ielts_db -Atc "SELECT count(*) FROM pg_tables WHERE schemaname='public'") != 0 ]]; then
  snapshot "$old"
fi
dc run --rm -T --no-deps backend python -m app.migrate
launch
trap - ERR
if [[ "$old" != manual ]]; then echo "$old" >.ops/previous; fi
echo "$RELEASE" >.ops/current.tmp
mv .ops/current.tmp .ops/current
echo "Live https://$domain ($RELEASE)"
