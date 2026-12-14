#!/usr/bin/env bash
# Starts or stops the end-to-end stack (docker-compose.e2e.yml). Usage: scripts/e2e-stack.sh up|down|logs <service>|status
set -euo pipefail
cd "$(dirname "$0")/.."
C="docker compose -f docker-compose.e2e.yml"
case "${1:-up}" in
  up)
    $C up -d
    echo "waiting for the cloud (first start compiles Next, ~1-2 min)..."
    for i in $(seq 1 120); do
      code=$(curl -s -o /dev/null -w '%{http_code}' http://localhost:3100/api/sync/time || true)
      if [ "$code" = "401" ]; then break; fi
      sleep 3
    done
    [ "$code" = "401" ] || { $C logs --tail 40 cloud; echo "cloud did not come up" >&2; exit 1; }
    echo "waiting for the edge..."
    for i in $(seq 1 120); do
      curl -fsS http://localhost:18081/v1/health >/dev/null 2>&1 && { echo "stack up (cloud :3100, edge :18081)"; exit 0; }
      sleep 2
    done
    $C logs --tail 40 edge; echo "edge did not come up" >&2; exit 1 ;;
  down) $C down -v --remove-orphans ;;
  logs) $C logs --tail "${3:-80}" "${2:-edge}" ;;
  status) $C ps ;;
esac