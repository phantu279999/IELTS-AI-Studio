#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
lock
old=$RELEASE
target=$(cat .ops/previous)
[[ "$target" =~ ^[0-9]+-[0-9]+$ ]]
for service in api web; do docker image inspect "projectlearnen-$service:$target" >/dev/null; done
export RELEASE="$target"
trap 'trap - ERR; export RELEASE="$old"; launch; exit 1' ERR
launch
trap - ERR
echo "$target" >.ops/current
echo "$old" >.ops/previous
