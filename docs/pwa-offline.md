# Offline till in the browser (PWA)

The browser device acts as a small local server: it reuses the sync protocol of
`docs/offline/02-sync-protocol.md` (number blocks, idempotent push).

## Done (`src/lib/offline`)

- `store.ts`: what the device keeps (number blocks, queue, rejected commands) behind an atomic
  interface. Only an in-memory implementation exists.
- `till.ts`: open register, sell and close register without a server.
- `sync.ts`: uploads the queue in order, reserves numbers before they run out, never sends twice.

## Pending

1. Register a browser as a device of the company (revocable from administration).
2. **Before any browser can pull:** `/api/sync/pull` sends users with their password hash and the
   permission tables, meant for a server in the shop. A browser device must get a reduced set
   without hashes.
3. IndexedDB store, service worker, install manifest.
4. Offline sales screen. It needs an exception in `CLAUDE.md`: without a connection there is no
   server rendering nor Server Actions.
5. Test on Android, iPhone and PC.
