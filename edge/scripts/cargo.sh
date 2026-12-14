#!/usr/bin/env bash
# Runs cargo inside Docker (rust:1-bookworm) with the whole repo mounted, so tests can read
# ../pos-core/fixtures and ../sync-protocol. Usage: edge/scripts/cargo.sh test --workspace
# Cargo registry and target dir live in named volumes (fast, and no Windows file-system churn).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
docker run --rm \
  -v "$ROOT":/work \
  -v biller-cargo-registry:/usr/local/cargo/registry \
  -v biller-cargo-target:/cargo-target \
  -e CARGO_TARGET_DIR=/cargo-target \
  -e CARGO_TERM_COLOR=never \
  ${EDGE_DOCKER_ARGS:-} \
  -w /work/edge rust:1-bookworm \
  bash -c "rustup component add rustfmt clippy >/dev/null 2>&1; cargo $*"