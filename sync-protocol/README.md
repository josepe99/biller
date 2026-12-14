# sync-protocol

Shared contract between the cloud (Next.js) and the local edge server (Rust).

- schemas/sync.schema.json - JSON Schema (draft 2020-12) of every message: PairRequest/Response, TimeResponse,
  PullResponse, NumberBlockRequest/Response, PushRequest/Response and the commands.
- ixtures/ - alid*.json must validate, invalid.json must be rejected. Both sides test against them
  (cloud: 	ests/contract, edge: its own contract tests).

Endpoints (all under `/api/sync`, JSON, `Authorization: Bearer <key>` + `X-Edge-Id` except `pair`):

| Method | Path | Purpose |
|---|---|---|
| POST | /pair | exchange a one-time pairing code for the API key |
| GET | /time | server time (clock check) |
| GET | /pull?entity=&cursor=&limit= | changes of one entity after a cursor, plus tombstones |
| POST | /number-blocks | reserve a block of invoice numbers for a checkout |
| POST | /push | send ordered commands; idempotent per command id |

Full specification: `docs/offline/02-sync-protocol.md`. Changing the schema means updating fixtures and both sides.
