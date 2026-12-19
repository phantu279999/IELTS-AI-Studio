#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
[[ ${1:-} =~ ^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}$ && ${2:-} =~ ^[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+$ ]] || { echo "Usage: bash deployment/init.sh learn.example.org admin@example.org"; exit 1; }
set -C
sed -e "s/^DOMAIN=.*/DOMAIN=$1/" -e "s/^DEFAULT_ADMIN_EMAIL=.*/DEFAULT_ADMIN_EMAIL=$2/" \
    -e "s/^JWT_SECRET_KEY=.*/JWT_SECRET_KEY=$(openssl rand -hex 64)/" \
    -e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 24)/" \
    -e "s/^DEFAULT_ADMIN_PASSWORD=.*/DEFAULT_ADMIN_PASSWORD=$(openssl rand -hex 20)/" .env.production.example >.env.production
echo "Created .env.production (0600)"
