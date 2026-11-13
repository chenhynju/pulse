#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
ENV_FILE="${ENV_FILE:-.env.production}"
test -f "$ENV_FILE"
compose=(docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE")
"${compose[@]}" build
"${compose[@]}" up -d postgres redis
"${compose[@]}" --profile maintenance run --rm migrate
"${compose[@]}" up -d api worker web
curl --fail --retry 20 --retry-delay 3 --retry-connrefused http://127.0.0.1:3001/api/v1/health/ready
printf '%s\n' 'Application rollout completed. Configure DNS/TLS separately; no demo seed was run.'
