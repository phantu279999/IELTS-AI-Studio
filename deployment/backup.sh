#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
lock
[[ -n $(dc ps -q --status running backend) ]] || exit 1
trap 'dc start backend' EXIT
dc stop backend
snapshot
dc start backend
trap - EXIT
# Only rotate timestamped complete snapshots from this tool. Always retain the newest.
find backups -mindepth 1 -maxdepth 1 -type d -name '????????T??????Z-[0-9]*' ! -name '*.tmp' -mtime +13 -exec test -f '{}/SHA256SUMS' \; -exec rm -rf -- '{}' \;
