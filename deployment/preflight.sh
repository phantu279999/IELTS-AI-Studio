#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
for tool in docker curl openssl python3 tar sha256sum flock; do command -v "$tool" >/dev/null; done
docker info >/dev/null
docker compose version
dc config --quiet
[[ $(stat -c %a .env.production) == 600 ]]
if git rev-parse --is-inside-work-tree &>/dev/null && git ls-files --error-unmatch .env.production &>/dev/null; then
  echo "Production secrets tracked by Git"; exit 1
fi
getent hosts "$domain" >/dev/null || { echo "Check DNS for $domain"; exit 1; }
df -h .
echo "Check ports 80/443, firewall and free disk before deployment."
