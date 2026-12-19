#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
exec 8>.ops/monitor-lock
flock -n 8 || exit 0
if flock -n .ops/lock true; then
  state=healthy
  probe || state=unavailable
  usage=$(df -P . | awk 'END {gsub(/%/,"",$5);print $5}')
  if (( usage >= 85 )); then state="disk-high-$state"; fi
  if [[ $(cat .ops/status 2>/dev/null || true) != "$state" ]]; then
    logger -t projectlearnen "$domain $state"
    if [[ -s .ops/webhook ]]; then
      curl -fsS --max-time 10 -H 'Content-Type: application/json' -d "{\"text\":\"$domain $state\"}" "$(cat .ops/webhook)" >/dev/null
    fi
    echo "$state" >.ops/status
  fi
  [[ "$state" == healthy ]]
fi
