# Progress log (offline / edge project)

| Phase | Status | Gate | Notes |
|---|---|---|---|
| 0 Environment and baseline | DONE | `node scripts/verify.mjs 0` OK (40 unit + 20 integration tests, no new type errors, `docker build` OK) | Rust will run in Docker; see DECISIONS.md |
| 1 pos-core and PosApi | DONE | `node scripts/verify.mjs 1 --skip-docker` OK, tag `offline-phase-1` | 24-case PosApi conformance suite, golden cart vectors |
| 2 Cloud sync surface | DONE | `node scripts/verify.mjs 2 --skip-docker` OK (184 integration + 66 unit + 41 contract tests, build, smoke), tag `offline-phase-2` | pair/time/pull/number-blocks/push, tombstones, edge ownership guards, `/admin/edge-nodes` |
| 3 Edge core (Rust) | DONE | `node scripts/verify.mjs 3 --skip-docker` OK: fmt, clippy -D warnings, 55+ Rust tests (golden vectors bit-exact, crash/atomicity, openapi drift, HTTP API), PosApi conformance 24/24 against the real binary, tag `offline-phase-3` | edge-core/store/api/biller-edge; HttpPosApi in pos-core |
| 4 Edge sync engine | IMPLEMENTED, GATE NOT GREEN YET | Rust: engine, client, `pair`, 23 wiremock + 4 contract + property-model tests pass. E2E real edge <-> real cloud: 6/6 pass on a warm stack. The last full `verify.mjs 4` run failed 1 of 6 on a cold stack (write conflict in `setEdgeCheckouts`); fixed with a retry (64 related tests pass) but the full gate was NOT re-run, so no `offline-phase-4` tag | Needs a WSL process alive during the run (see DECISIONS) |
| 5 pos-web SPA | pending | | |
| 6 E2E, chaos, performance | pending | | |
| 7 Operations and delivery | pending | | |
