# Offline till in the browser (PWA)

A phone, tablet or PC sells at `/caja` with or without internet. It acts as a small local server: it
reuses the sync protocol of `docs/offline/02-sync-protocol.md` (number blocks, idempotent push).

## Setting up a device

1. Administration → Equipos para vender → Nuevo equipo → "Celular, tablet o PC", with one checkout.
   From then on the cloud no longer opens, charges or closes that checkout.
2. Generate the code (one use, 15 minutes).
3. On the device open `/caja` and enter the code. On iPhone add the page to the home screen first:
   the installed app does not share its data with Safari.
4. The cashier signs in once, with internet. After that no connection is needed.

## How it works

| Piece | Where |
| --- | --- |
| Screen | `src/app/caja`, `src/components/features/till` |
| Sales, register, queue | `src/lib/offline/till.ts`, `sync.ts` |
| Data on the device (IndexedDB) | `src/lib/offline/device-db.ts` |
| Pairing, cashier, downloads | `src/lib/offline/device.ts` |
| Opening without internet | `public/sw.js` (only `/caja` and its static files, never `/api`) |

- Numbering a sale and queueing it is one atomic write. Resending is safe: the server answers with the
  stored result.
- It syncs after each operation, every 30 seconds and when the connection returns.
- The device downloads products, customers (name and RUC only) and the business name. Never users,
  passwords, permissions or costs.
- The server checks the device key, that the cashier signed in on that device, and every sale again.
- Revoking the device stops it on its next connection and deletes its catalogue; unsent sales stay
  and are sent if it is reactivated. While it has no connection it cannot know it was revoked.

## Exception to the rendering rules

`CLAUDE.md` asks for server rendering and Server Actions. `/caja` cannot follow either: without a
connection there is no server. It is a static page without data that talks to `/api/sync`.

## Limits

- Needs HTTPS (browsers require it for offline pages and the camera).
- The device key is stored in the browser: whoever unlocks the device can use it. Revoke lost devices.
- Clearing the browser data deletes unsent sales. The app asks the browser to keep them, which the
  browser may refuse.
- Changing cashier needs internet.
- One payment method per sale. Card terminals are not driven from here: charge on the terminal, then
  confirm.
- It reserves 200 invoice numbers at a time and asks for more when fewer than 50 are left. With none
  left it stops selling until it connects.
- Stock is not shown; the server subtracts it when the sale arrives.
- The printed receipt is internal, not an electronic invoice.
- Tested in desktop Chrome with the network cut. **Not yet tested on a real Android phone or iPhone.**
