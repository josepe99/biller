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
