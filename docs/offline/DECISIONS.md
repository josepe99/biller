# Decisions log (offline / edge project)

Format: date · phase · context → decision → why. The executor registers every decision it takes
without asking the programmer.

## Phase 0

- **Rust runs in Docker, not in WSL.** WSL Ubuntu has no Rust, no C compiler and no Node, and installing
  them needs `sudo`. Rust builds/tests will run in `rust:1-bookworm` containers (image already pulled),
  with named volumes for the cargo registry and `target/`. Node tests run on Windows (Node 24) against the
  Mongo container.
- **WSL stops when no session is open and takes Docker with it.** A background `wsl -d Ubuntu -- sleep infinity`
  must stay running while containers are needed.
- **`tsc` baseline is a Node script** (`scripts/tsc-baseline.mjs`), not bash, because WSL has no Node. The baseline
  must be (re)generated right after `npx prisma generate`; a stale Prisma client makes it report wrong errors.
- **Integration tests run on the host** against `localhost:27017` (compose started with `MONGO_PORT=27017`),
  each test file in its own `biller_test_*` database.
- **`@testing-library/jest-dom` pinned to `^6`.** v8 requires Vitest 5 and made `npm ci` fail in the Docker image
  (ERESOLVE). Vitest stays on `^3`.
- **Error codes differ from the plan text.** Removing a cart line without a valid admin password throws
  `ADMIN_AUTH_INVALID` (empty password included); 5 wrong attempts lock the requester for 5 minutes with
  `ADMIN_AUTH_LOCKED` (in memory, resets on restart). The edge must use these exact codes.
- **Finding: `Sale.saleNumber` is globally unique but numbering is per checkout.** Two checkouts with the same
  (`invoicePrefix`, `invoiceMiddle`) would both issue `001-001-0000001` and the second charge fails with a unique
  violation. Consequences for this project: (1) number blocks must be validated against the checkout's own
  prefix/middle; (2) the cloud must refuse creating/assigning two checkouts with the same (prefix, middle) —
  tracked as task P2.8b; (3) test checkouts get a distinct `middle`.
- **Finding: `authorizeWithAdminPassword` accepts the password of ANY active admin** and returns the first match.
  The edge reproduces this behaviour (bcrypt compare against every active admin).
- **Finding: stock is not decremented on sale** (confirmed by a characterization test). v1 keeps it that way (D7).

## Phase 2

- **MongoDB quirk (bit us twice):** a filter `field: null` does NOT match documents where the field is missing.
  Everything new writes `deletedAt: null` / `usedAt: null` explicitly AND reads with
  `OR: [{ field: null }, { field: { isSet: false } }]` (EdgePairingCode.usedAt, EmailTemplate, Connection, EdgeNode).
- **Idempotency by receipt:** `SyncReceipt` has a `clientRef` (the `payload.clientId` of the record a command created)
  so later commands can reference it (a sale pointing at a cash register opened offline).
- **Cursor + tombstones:** `(updatedAt, id)` cursor; `tombstones` use `(deletedAt, id)`. `cash_registers` are pulled only
  on the first pull (OPEN ones of the edge's checkouts) because from then on the edge owns them.
- **Clock policy for `createdAt`/`occurredAt` (supersedes the 24 h wording of 01-architecture):** an edge may legitimately
  be offline for days, so OLD dates are accepted. A date more than 10 minutes in the FUTURE is replaced by the reception time.
- **Block reservations are serialized per checkout inside the process** (`runExclusive`) with the write-conflict retry as a
  safety net across processes: 20 simultaneous requests used to produce dozens of aborted transactions.
- **`ajv`/`ajv-formats` are runtime dependencies** now (the cloud validates incoming messages against the shared schema).
- **Checkout numbering:** assigning checkouts to an edge fails when two checkouts share (prefix, middle) anywhere in the system
  (`CHECKOUT_NUMBERING_CONFLICT`), because `Sale.saleNumber` is unique globally.
- **Customers need a RUC to sync.** `Customer.ruc` is `@unique` and MongoDB treats `null` as a value, so the database can hold
  only ONE customer without RUC (a pre-existing limit of the cloud). A `customer.upsert` without RUC is rejected on its own
  (`INVALID_PAYLOAD`, the batch goes on). The edge must require a RUC before creating a customer offline.
- **Close of a cash register** reuses `CashRegisterController.closeCheckout` (not inside the receipt transaction); replays are
  detected by comparing `closedAt`/`closedById` of the already-closed register.

## Phase 3 (edge core, Rust)
- **rusqlite (bundled SQLite) instead of sqlx.** One writer connection behind a mutex, `spawn_blocking` from axum. Simpler atomic
  transactions (`BEGIN IMMEDIATE`), FTS-free, no async driver. WAL + `synchronous=FULL` as planned.
- **Product search uses `LIKE %q%` (with `%`/`_` escaped), not FTS5.** The cloud searches "contains", and prefix-token FTS would behave
  differently (the conformance suite compares them). Indexes on name/barcode are enough for the catalog sizes in scope.
- **OpenAPI is generated from the route table** that also builds the axum router (`edge/openapi.json`, drift test), not from utoipa
  schema derives. Request/response shapes are verified by the PosApi conformance suite instead of a derived schema.
- **Charge does not validate that payments cover the total** (same as the cloud's `charge`; the conformance suite pays `1` for a
  `10000` cart). The cloud push DOES validate (`PAYMENTS_MISMATCH`), so the UI must always send complete payments.
- **Login lock**: 5 wrong passwords lock the account 5 minutes (same thresholds as the admin-password check). Sessions last 60 minutes,
  heartbeat slides them up to `refresh_before` (5 days), as in the cloud.
- **`invoiceEmailConfigured` is `true` on the edge**: the cloud sends the invoice e-mail when it applies the sale.
- **Refs in commands**: a register/customer created on the edge is referenced by `clientId` (UUID), one that came from the cloud by
  `cloudId` (24-hex ObjectId). The edge never rewrites ids after a sync.
- **Test-only code** (`/__test/*` endpoints, `Store::test_set_product_price`) is behind the `test-support` cargo feature, absent from release builds.
- **Conformance fixture**: `edge/fixtures/dev-seed.json` must not contain data the suite creates (barcode 7799123456789, RUC 8877665-4).
- Test infra: `test:int` runs with `--maxWorkers=4` (8 parallel `prisma db push` exhausted the host's memory).

## Phase 4 (sync engine)
- **Pull of `checkouts` is scoped to the edge** (`edge.checkoutIds`). Before, the edge received every checkout and asked the cloud for
  invoice numbers of other people's checkouts (403 in a loop). Assigning a checkout touches its `updatedAt`, so an edge that already has a cursor sees it.
- **Admin mutations of edges retry on write conflicts** (`createEdgeNode`, `setEdgeCheckouts`, `deleteEdge`): the edge may be reserving numbers on the same checkout rows.
- **A cloud OPEN register that clashes with the edge's own open one is skipped on pull** (not inserted): inserting would violate the
  one-open-register-per-checkout rule and stall the sync forever. The edge's open command is rejected by the cloud and shown to the admin (S11).
- **Environment**: Docker lives in WSL; the VM shuts down (taking containers with it) when no `wsl` process is running. Long runs (`verify.mjs`, e2e)
  need one alive, e.g. `wsl -d Ubuntu -- sleep infinity` in another terminal.
- The crash test child exits with code 137 instead of `abort()` (abort left a `core.*` dump in the repo; `core*` is also git-ignored).
