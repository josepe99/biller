Objective: persist the POS cart as a DRAFT Sale saved item by item, and require admin-password authorization (audited) to delete items.
Branch: feat/persistent-sale-drafts · Delivery: ask-on-risk · Test runner: none (verification via typecheck + scripted checks against the dev stack).

## Specs

- S1 (persistence): "quiero persistencia de los productos que se estan cargando, porque a veces se recarga la pagina y off el sistema" — "me gustaría que se cree el registro de la venta y se vaya cargando uno por uno mientras se carga". Acceptance: after a page reload the cart (items, quantities, customer) is restored from the server.
- S2 (single model): "tal vez podriamos solo modificar el schema actual, ya que esto no está en producción". Agreed design: add `DRAFT` to `SaleStatus`; a draft carries a unique placeholder `saleNumber` (`DRAFT-<id>`); the real invoice number is assigned only when charging, in one operation, so invoice numbering has no gaps. `@unique` on `saleNumber` stays.
- S3 (authorized deletion): "al querer eliminar un producto por ejemplo, solo se elimina de la venta si lo autoriza un administrador con su contraseña, esto aplica a todos, incluso un administrador debe poner su contraseña para eliminar, en caso de no ser admin cualquier contraseña de cualquier admin funciona y esto se registra como un deletedBy". Acceptance: deleting an item from a draft requires an admin password verified on the server; the item is soft-deleted with `deletedAt`, `deletedById` (authorizing admin) and `requestedById` (logged-in user); a wrong password deletes nothing.
- S4 (no draft leaks): every existing read of sales (reports, history, cash register totals, credit notes, invoice email, inactivity) excludes `DRAFT` through one shared filter.
- Assumption A1: one open draft per checkout + user; it is resumed on load.
- Assumption A2: S3 also covers lowering a quantity and cancelling/clearing the whole sale (both remove products from the sale). To confirm with the user.

## Tasks

- [x] T1 — S2, S4: schema (`DRAFT`, SaleItem audit fields) + shared non-draft filter applied to every sale read. Route: inline.
- [x] T2 — S1, S2: draft server actions (get/create draft, add/update item, set customer) + charge converts draft to COMPLETED with real number. Route: inline.
- [x] T3 — S1: client cart hook backed by the draft (optimistic UI, restore on reload). Route: inline.
- [x] T4 — S3: admin-password authorization action + delete dialog in the cart, audited soft delete. Route: inline.

## Log

- L1 (2026-12-11, user, verbatim): "otra cosa, quiero persistencia de los productos que se estan cargando, porque a veces se recarga la pagina y off el sistema, es más me gustaría que se cree el registro de la venta y se vaya cargando uno por uno mientras se carga, no sé si eso es optimo o no / porque al querer eliminar un producto por ejemplo, solo se elimina de la venta si lo autoriza un administrador con su contraseña, esto aplica a todos, incluso un administrador debe poner su contraseña para eliminar, en caso de no ser admin cualquier contraseña de cualquier admin funciona y esto se registra como un deletedBy"
- L2 (user, verbatim): "me gusta la idea del SaleDraf, pero tal vez podriamos solo modificar el schema actual, ya que esto no está en producción, por ejemplo que sea unico por ejemplo el conjunto de (Sale.saleNumber, el campo donde se guarda DRAFT)" — compound unique rejected (null drafts collide, allows duplicate invoice numbers across statuses); placeholder saleNumber agreed.
- L3 (user, verbatim): "Ok, haremos lo siguiente, tu haz el cambio mientras, yo ya elimine todo de la base de datos"
- L4: Branch created; CodeGraph initialized; read-only explorer mapping the sale flow.
- L5: T1 done: `LIVE_SALE`/`LIVE_ITEMS` (src/lib/constants/sale-filters.ts) applied to every sale read (sale, creditNote, checkout, reports, invoice email, inactivity); DRAFT hidden from report status options. T2 done: SaleDraftController + saleDraftActions (user and register resolved server-side; prices computed server-side; lowering/removing = audited soft delete + replacement line; charge = Mongo transaction with atomic invoiceSequence increment). Evidence: `prisma validate` OK; `tsc --noEmit` error set identical to base commit (pre-existing errors only, same files and counts).
- L6: T3+T4 done: useCartManager backed by the draft (optimistic, ordered server calls, restore + customer restore on load); payment charges the draft server-side; AdminAuthorizationDialog for every decrease/removal; quantity input now commits on blur/Enter (typing "15" over "5" no longer passes through a decrease). Evidence: tsc error set identical to base; temporary e2e script against the dev DB (cleaned up): 12/12 PASS (S1 restore, S2 placeholder + charge numbering 467→468, S3 wrong/missing password refused, audited soft delete deletedById/requestedById, lockout after 5 failures, S4 draft hidden from history/lookup/DRAFT filter); GET / with a temporary cashier session → 200, no new log errors. Not done: cancel-whole-sale has no UI today (unreachable before this change too).
