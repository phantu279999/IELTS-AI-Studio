#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$PWD" =~ ^/[a-zA-Z0-9_./-]+$ && -s .ops/current ]] || exit 1
umask 077
tmp=$(mktemp)
trap 'rm -f "$tmp" "$tmp.err"' EXIT
if ! LC_ALL=C crontab -l >"$tmp" 2>"$tmp.err"; then
  grep -q "no crontab for" "$tmp.err" || { cat "$tmp.err"; exit 1; }
fi
sed -i '/# ProjectLearnEN-35$/d' "$tmp"
case "${1:-}" in
  install)
    echo "15 3 * * * cd $PWD && bash deployment/backup.sh >>.ops/backup.log 2>&1 || logger -t projectlearnen backup-failed # ProjectLearnEN-35" >>"$tmp"
    echo "*/5 * * * * cd $PWD && bash deployment/monitor.sh >>.ops/monitor.log 2>&1 # ProjectLearnEN-35" >>"$tmp" ;;
  remove) ;;
  *) echo 'Choose install or remove'; exit 1 ;;
esac
crontab "$tmp"
