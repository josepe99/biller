#!/usr/bin/env bash
# Starts (or stops) a real biller-edge built with the `test-support` feature, in Docker, on port 18080.
# It is the system under test of `npm run test:edge`. Usage: scripts/edge-test-server.sh start|stop|logs
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NAME=biller-edge-test
PORT="${EDGE_PORT:-18080}"
case "${1:-start}" in
  stop) docker rm -f "$NAME" >/dev/null 2>&1 || true ;;
  logs) docker logs "$NAME" 2>&1 | tail -n "${2:-60}" ;;
  start)
    docker rm -f "$NAME" >/dev/null 2>&1 || true
    docker run -d --name "$NAME" -p "$PORT:8080" \
      -v "$ROOT":/work -v biller-cargo-registry:/usr/local/cargo/registry -v biller-cargo-target:/cargo-target \
      -e CARGO_TARGET_DIR=/cargo-target -e CARGO_TERM_COLOR=never -w /work/edge rust:1-bookworm bash -c '
        set -e
        cargo build -p biller-edge --features test-support
        mkdir -p /tmp/e
        printf "listen = \"0.0.0.0:8080\"\ndata_dir = \"/tmp/e/data\"\nlog_dir = \"/tmp/e/logs\"\n" > /tmp/e/c.toml
        /cargo-target/debug/biller-edge --config /tmp/e/c.toml dev-seed --fixture /work/edge/fixtures/dev-seed.json
        exec /cargo-target/debug/biller-edge --config /tmp/e/c.toml run' >/dev/null
    for i in $(seq 1 180); do
      if curl -fsS "http://localhost:$PORT/v1/health" >/dev/null 2>&1; then echo "edge up on :$PORT"; exit 0; fi
      sleep 2
    done
    docker logs "$NAME" 2>&1 | tail -n 40
    echo "edge did not start" >&2; exit 1 ;;
esac