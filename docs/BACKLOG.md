# Production Readiness Backlog

This backlog lists the gaps between the current codebase and a production-grade
POS system. It is based on the code as of this restructuring, not on wishes: each
item references the relevant files and states what "done" means.

## Priority legend

| Tag | Meaning |
| --- | --- |
| **P0** | Blocker. Do not run real sales/money without it. |
| **P1** | Required for a safe, supportable launch (or shortly after). |
| **P2** | Important, can follow launch in a planned iteration. |
| **P3** | Nice to have / future growth. |

Effort: **S** ≈ up to 1 day · **M** ≈ 2–5 days · **L** ≈ 1–2 weeks · **XL** ≈ 2+ weeks.

---

## SEC — Security & access control

- [ ] **SEC-01 · P0 · Enforce authorization in every server action**
  Current: files in `src/lib/actions/` expose CRUD directly (e.g.
  `userActions.ts` allows create/delete users, `productActions.ts` allows
  product create/update/delete) with no session or permission check. Server
  actions are public HTTP endpoints, so `middleware.ts` does not protect them.
  Required: a `requireSession()` / `requirePermission(resource, action)` helper
  (using `hasPermission`) at the start of every action and controller mutation;
  typed `{ ok: false, error }` results; role checks for admin-only data.
  Done when: every exported action is guarded and has a negative test.
  Effort: M.

- [ ] **SEC-02 · P0 · Validate sessions in middleware, not only cookie presence**
  Current: `src/middleware.ts` only checks that a `sessionId` cookie exists and
  redirects otherwise.
  Required: verify the session exists, is not expired/deleted, belongs to an
  active user, and refresh/redirect appropriately. Use an edge-safe lookup
  (avoid importing Prisma into middleware) or a lightweight signed cookie.
  Done when: a forged/expired `sessionId` cannot open protected pages.
  Effort: M.

- [ ] **SEC-03 · P0 · Harden login and session lifecycle**
  Current: IP is hard-coded to `'server-action'` and user-agent is `undefined`
  (`src/lib/actions/auth.ts`); the cookie expires after 1 h while the DB session
  is extended by the client, so the cookie and session diverge; lockout has no
  admin unlock; no password policy.
  Required: capture real IP/user-agent via `headers()`, rolling cookie refresh
  aligned with `expiresAt`, configurable password policy, admin unlock, and
  session rotation on login. Add per-IP and per-account rate limiting.
  Done when: brute-force tests are throttled and sessions behave consistently.
  Effort: M.

- [ ] **SEC-04 · P0 · Remove duplicated auth implementations**
  Current: `src/lib/utils/auth.ts`, `auth-fixed.ts`, `auth-edge.ts`,
  `session-edge.ts`, `session-fetch.ts`, `session-manager.ts` and `storage.ts`
  overlap; `getSessionByIdAction` returns `Not implemented`
  (`src/lib/actions/auth.ts:80`).
  Required: one server-side auth module + one client session helper; delete or
  clearly mark dead variants; implement the missing action.
  Done when: a single flow is used by layout, middleware and UI.
  Effort: M.

- [ ] **SEC-05 · P1 · CSRF and security headers**
  Required: verify Next server-action origin checks; add CSP, HSTS,
  `X-Frame-Options`/`frame-ancestors`, `X-Content-Type-Options`,
  `Referrer-Policy`, and a strict `SameSite` cookie policy. Document the threat
  model. Done when: headers pass a security scan and mutations reject
  cross-origin requests. Effort: S.

- [ ] **SEC-06 · P1 · Input validation everywhere**
  Current: `zod` is a dependency but actions accept `any`/raw objects; search
  strings go straight to Prisma.
  Required: Zod schemas at action boundaries, shared DTOs, consistent error
  mapping, length/format limits (RUC, barcode, email, money).
  Done when: invalid payloads are rejected before reaching controllers.
  Effort: M.

- [ ] **SEC-07 · P1 · Audit log for sensitive operations**
  Required: append-only audit records for login/logout, user/role/permission
  changes, price/cost changes, discounts, voids, refunds, cash withdrawals and
  cash-register close. Include actor, IP, before/after, timestamp.
  Done when: an admin can trace who changed what. Effort: M.

- [ ] **SEC-08 · P2 · Secrets and env validation**
  Required: validate required env vars at boot and fail fast; document secret
  rotation; no secrets in the repo; `.env.example` kept in sync. Effort: S.

- [ ] **SEC-09 · P2 · Dependency and supply-chain checks**
  Required: `npm audit`/Dependabot in CI, pinned runtime versions, lockfile
  policy. Effort: S.

- [ ] **SEC-10 · P2 · Session cleanup and revocation**
  Required: scheduled job for expired sessions (docs already suggest it) and an
  admin screen to revoke a user's sessions. Effort: S.

---

## FIN — Financial integrity & domain

- [ ] **FIN-01 · P0 · Stop using `Float` for money**
  Current: `prisma/schema.prisma` stores `Product.price`, `cost`, `Sale.total`,
  `subtotal`, `tax`, `discount`, `SaleItem.*`, `Transaction.amount`,
  `CreditNote.total` as `Float`.
  Required: `Decimal` (MongoDB Decimal128) or integer minor units for PYG;
  migrate existing data; centralize rounding and IVA (0/5/10 %) rules.
  Done when: totals are exact and server-recomputed, never trusted from the
  client. Effort: L.

- [ ] **FIN-02 · P0 · Make sale creation atomic and idempotent**
  Current: `SaleController.create` runs `this.datasource.create()` and a
  checkout read in parallel, then updates `invoiceSequence` in a separate call
  (`src/lib/controllers/sale.controller.ts`). Concurrent sales can duplicate or
  skip invoice numbers, and a failure leaves partial state.
  Required: one `prisma.$transaction` for sale + items + payments + stock +
  invoice sequence, with optimistic locking/retry and an idempotency key for
  double-submit protection.
  Done when: parallel sales produce unique, gap-free numbers and no partial
  sales. Effort: L.

- [ ] **FIN-03 · P0 · Inventory movements and stock updates**
  Current: selling a product does not decrement `Product.stock`, and there is no
  stock ledger or availability check. Credit notes do not restore stock.
  Required: `StockMovement` model (sale, return, adjustment, purchase, transfer),
  atomic decrement on sale, restore on refund/credit note, negative-stock policy.
  Done when: stock always equals the sum of movements and cannot go negative
  without an explicit override. Effort: L.

- [ ] **FIN-04 · P1 · Cash register movements end-to-end**
  Current: `src/components/checkout/WithdrawButtonClient.tsx` only simulates a
  withdrawal (`TODO`), and `src/app/cash-registers/[cashRegisterId]/components/CashRegisterForm.tsx`
  has a `TODO` save. Closing discrepancies are partly UI-only.
  Required: persist withdrawals/deposits/cash-in/cash-out as `Transaction`s,
  bind every sale to the open `CashRegister`, compute expected vs counted per
  payment method, block sales when no register is open, and implement the save
  flow. Done when: a full shift can be opened, operated, withdrawn from and
  closed with an auditable difference. Effort: L.

- [ ] **FIN-05 · P1 · Refunds, voids and credit notes**
  Required: enforce `refunded <= sold`, valid status transitions, authorization
  for voids, payment reversal, stock restore, and credit-note numbering.
  Done when: no path allows refunding more than was charged. Effort: M.

- [ ] **FIN-06 · P1 · Invoice numbering rules**
  Required: define per-checkout sequences, gap handling, cancellation and
  credit-note ranges, and a concurrency-safe generator. Done when: sequences are
  auditable and never reused. Effort: M.

- [ ] **FIN-07 · P2 · Daily close and reconciliation**
  Required: day-close report per checkout/cashier (sales by method, taxes,
  discounts, withdrawals, opening/closing cash) and an accountant export.
  Effort: M.

- [ ] **FIN-08 · P2 · Soft-delete and query consistency**
  Required: audit every query for `deletedAt: null`, add missing indexes, and
  provide restore paths. Done when: deleted records never leak into totals.
  Effort: M.

---

## FIS — Fiscal / legal (Paraguay)

- [ ] **FIS-01 · P0 · Define the legal invoicing requirement**
  Required: confirm with the business/accountant whether electronic invoicing
  (SIFEN/SET), timbrado, contingency mode, and certificate handling are required
  before launch, and choose build vs. certified provider. This decision drives
  the rest of this section. Effort: S (decision) / XL (integration).

- [ ] **FIS-02 · P1 · Legal receipt/invoice fields**
  Current: PDFs exist (`src/lib/actions/pdf.actions.ts`, `pdfkit`) but are not
  validated as fiscal documents.
  Required: business name/RUC, timbrado number and validity, establishment and
  point of emission, invoice number, IVA discrimination, customer RUC, totals,
  "original/copy", credit-note reference, and QR/barcode as applicable.
  Effort: L.

- [ ] **FIS-03 · P1 · VAT books and accountant exports**
  Required: Libro IVA Ventas/Compras (and credit notes) in CSV/XLSX with the
  legally required columns and period filters. Effort: M.

- [ ] **FIS-04 · P1 · Customer tax data**
  Required: RUC/DV validation, billing address, tax condition, and correct
  handling of unnamed consumers. Effort: S.

- [ ] **FIS-05 · P2 · Electronic invoicing integration (if required)**
  Required: signing, submission, acknowledgment, contingency, retries,
  certificate storage and monitoring. Effort: XL.

---

## POS — Core operations

- [ ] **POS-01 · P0 · Cash register open/close gate**
  Required: single open register per checkout (enforced in DB), register
  required for sales, shift lock when closed, and a forced close with reason.
  Done when: two users cannot open the same checkout concurrently and sales
  cannot happen without a shift. Effort: M.

- [ ] **POS-02 · P1 · Receipt printing**
  Required: 58/80 mm thermal layout and browser print view, reprint by sale,
  and clear separation between internal ticket and legal invoice. Effort: M.

- [ ] **POS-03 · P1 · Barcode and scale workflow**
  Required: scanner-friendly focus handling, keyboard-wedge support, weight/price
  entry for `KG`, quantity rules per `ProductUnity`, and fast search fallback.
  Effort: M.

- [ ] **POS-04 · P1 · Inventory management completeness**
  Required: stock adjustments with reason, low-stock thresholds/notifications,
  bulk CSV import/export, barcode generation, and purchase cost history.
  Effort: L.

- [ ] **POS-05 · P1 · Customer accounts**
  Required: purchase history/statement, credit sales and limits, duplicate
  detection (RUC/email/phone), and merge/link rules. Effort: M.

- [ ] **POS-06 · P2 · Discounts, price lists and promotions**
  Required: authorization for manual discounts/voids, scheduled promotions,
  customer/category price lists, and rounding rules. Effort: L.

- [ ] **POS-07 · P2 · Multi-checkout / multi-cashier hardening**
  Required: per-checkout permissions, manager override, and clear UI when
  another cashier owns a register. Effort: M.

- [ ] **POS-08 · P3 · Offline/PWA sales queue**
  Required: assess whether stores need offline mode; if yes, design a local
  queue with conflict handling. Effort: XL.

---

## PAY — Payments

- [ ] **PAY-01 · P1 · Lock down payment math**
  Required: server-side validation that payments cover the total, change only
  for cash, voucher/reference required for non-cash, and no negative/zero
  payments. Currently totals come from the client.
  Done when: tampered payloads are rejected. Effort: M.

- [ ] **PAY-02 · P1 · Decide payment integrations**
  Current: card, Tigo Money, Personal Pay, QR, transfer and crypto are only
  recorded manually (`PaymentMethod` enum).
  Required: choose which need real integration (acquirer, QR provider), define
  reconciliation and refund flows. Effort: XL (per provider).

- [ ] **PAY-03 · P2 · Settlement and reconciliation**
  Required: import acquirer/bank settlement files and reconcile against
  transactions; report unreconciled items. Effort: L.

- [ ] **PAY-04 · P2 · Fees and cash rounding**
  Required: per-method fees and PYG cash rounding rules reflected in totals.
  Effort: M.

---

## RPT — Reporting

- [ ] **RPT-01 · P1 · Date/timezone correctness**
  Current: recent commits and `scripts/debug-date-filtering.ts` show repeated
  fixes for MongoDB/date-range filtering in `reports.datasource.ts`.
  Required: a single date utility based on the business timezone
  (`America/Asuncion`), inclusive-day semantics, and tests for month/year
  boundaries and DST. Done when: report totals match a hand-computed fixture.
  Effort: M.

- [ ] **RPT-02 · P1 · Scale the reports**
  Required: pagination/caps, indexes for `Sale.createdAt/status/userId`, cursor
  or aggregation-based totals, and caching for expensive dashboards. Effort: M.

- [ ] **RPT-03 · P1 · Exports and delivery**
  Required: CSV/XLSX exports in addition to PDF, scheduled email delivery, and
  a stable report contract. Effort: M.

- [ ] **RPT-04 · P2 · Business dashboards**
  Required: daily sales, margin, top products, cashier performance, low stock,
  inventory valuation, and tax summary. Effort: L.

---

## OPS — Reliability, data & operations

- [ ] **OPS-01 · P0 · Database backup and restore**
  Required: automated MongoDB snapshots, retention policy, encrypted storage,
  documented restore procedure, and a restore drill. Done when: the team can
  restore a recent backup on a clean environment. Effort: M.

- [ ] **OPS-02 · P0 · Schema change strategy**
  Current: scripts use `prisma db push` and the MongoDB datasource has no
  migration history.
  Required: environment-safe schema rollout (versioned scripts/checks), seed
  idempotency, and no destructive push in production. Effort: M.

- [ ] **OPS-03 · P1 · Error handling and resilience**
  Current: many actions swallow errors and return `null`/`[]`
  (e.g. `productActions.ts`), hiding failures.
  Required: typed domain errors, consistent user messages, global error
  boundary, retries for transient DB failures, timeouts and connection pooling.
  Effort: M.

- [ ] **OPS-04 · P1 · Observability**
  Required: structured logs with request IDs, error tracking (e.g. Sentry),
  metrics (sales/min, failed logins, latency, DB errors), dashboards and alerts.
  Effort: M.

- [ ] **OPS-05 · P1 · Health checks**
  Required: `/api/health` (liveness + DB readiness), graceful shutdown, and
  deployment probes. Effort: S.

- [ ] **OPS-08 · P1 · No database access during build**
  Current: `/cash-registers` was a server component querying MongoDB, so
  `next build` failed without a running database. It now sets
  `dynamic = 'force-dynamic'`; audit the remaining server pages for the same
  issue and make CI build against a Mongo service container (or prove the build
  is DB-free). Done when: a clean build works with no database. Effort: S.

- [ ] **OPS-06 · P2 · Rate limiting and abuse protection**
  Required: edge/WAF rate limits for auth and expensive endpoints, plus bot
  protection. Effort: M.

- [ ] **OPS-07 · P2 · Data retention and privacy**
  Required: retention policy for sessions/audit logs, PII handling, export and
  deletion process. Effort: M.

---

## QLT — Quality & delivery

- [ ] **QLT-01 · P0 · Automated tests**
  Current: there is no test runner; `scripts/test-*.{js,ts}` are ad-hoc probes.
  Required: Vitest/Jest + Testing Library for units and server actions, and
  Playwright for E2E. Minimum suites: login/lockout, authorization, sale totals
  and IVA, invoice numbering under concurrency, stock movements, cash close.
  Effort: L.

- [ ] **QLT-02 · P0 · Remove build error suppression**
  Current: `next.config.mjs` sets `typescript.ignoreBuildErrors: true` and
  `eslint.ignoreDuringBuilds: true`.
  Required: fix type/lint errors, remove both flags, and make `typecheck` +
  `lint` required. Done when: a clean `next build` passes with checks enabled.
  Effort: L.

- [ ] **QLT-03 · P0 · CI pipeline**
  Required: GitHub Actions (or equivalent) running install, `prisma validate`,
  typecheck, lint, tests and build on every PR; branch protection on `main`.
  Effort: M.

- [ ] **QLT-04 · P1 · Containers and reproducible builds**
  Required: multi-stage `Dockerfile` (or chosen platform config), pinned base
  image, `output: 'standalone'`, and documented run commands. Effort: M.

- [ ] **QLT-05 · P1 · Environments and smoke tests**
  Required: dev/staging/prod separation, preview deploys, seeded staging data,
  and a post-deploy smoke test (login, sale, invoice PDF). Effort: M.

- [ ] **QLT-06 · P2 · Developer workflow**
  Required: Prettier/EditorConfig, pre-commit hooks (lint-staged), commit
  conventions, PR template and changelog. Effort: S.

- [ ] **QLT-07 · P2 · Accessibility and performance**
  Required: label/focus/contrast audit, responsive check, bundle analysis, and
  revisit `images.unoptimized: true`. Effort: M.

---

## UX — Product experience

- [ ] **UX-01 · P1 · Remove simulated/placeholder flows**
  Current: withdrawal simulation (`WithdrawButtonClient.tsx`), cash-register
  save `TODO` (`CashRegisterForm.tsx`), `getSessionByIdAction` not implemented,
  and docs describing API routes that do not exist (`docs/category-api.md`).
  Required: finish or explicitly disable these flows; no dead "success" toasts.
  Effort: M.

- [ ] **UX-02 · P1 · Destructive-action safety**
  Required: confirmations, typed confirmation for high-risk actions, and
  undo/soft-delete everywhere. Effort: S.

- [ ] **UX-03 · P2 · Cashier speed features**
  Required: keyboard shortcuts, recent/favorite products, quantity editing,
  hold/resume sale, and clear busy states. Effort: M.

- [ ] **UX-04 · P2 · Notifications**
  Required: low stock, session expiring, register open too long, failed sync.
  Effort: M.

- [ ] **UX-05 · P3 · Internationalization**
  Required: extract Spanish strings and add English if the business needs it.
  Effort: L.

---

## DEP — Deployment & production configuration

- [ ] **DEP-01 · P0 · Choose and provision hosting**
  Required: app hosting (Vercel/Node/containers), MongoDB (Atlas or managed
  replica set), TLS, domain, environment variables, and network access rules.
  Effort: M.

- [ ] **DEP-02 · P1 · Production runtime configuration**
  Required: secure headers, compression, upload limits, cron/worker for
  cleanup/reports, log retention, and secret management. Effort: M.

- [ ] **DEP-03 · P1 · Runbooks**
  Required: incident response, rollback, backup restore, certificate/timbrado
  renewal, and on-call contacts. Effort: S.

- [ ] **DEP-04 · P2 · Disaster recovery**
  Required: RPO/RTO targets, multi-region or cold standby decision, and a
  tested recovery. Effort: L.

---

## Known incomplete code markers

| File | Marker | Impact |
| --- | --- | --- |
| `src/components/checkout/WithdrawButtonClient.tsx` | `TODO: call server action ... For now just simulate` | Cash withdrawals are not recorded. |
| `src/app/cash-registers/[cashRegisterId]/components/CashRegisterForm.tsx` | `TODO: Implement save logic` | Cash register details cannot be saved from this page. |
| `src/lib/actions/auth.ts` | `getSessionByIdAction` returns `Not implemented` | Any caller relying on it fails. |
| `src/middleware.ts` | Only checks cookie presence | Forged/expired sessions pass the gate. |
| `src/app/cash-registers/page.tsx` | Reads `reg.finalCash`, which does not exist in `CashRegister` | "Dinero al Cerrar" always shows `-`. |
| `src/lib/actions/*.ts` | No session/permission guard | Data can be read/changed by any caller reaching the action. |
| `src/lib/types.ts` + `src/lib/types/index.ts` | Two competing type entry points; `@/lib/types` resolves to the incomplete file | Many `Module has no exported member` type errors. |
| `next.config.mjs` | `ignoreBuildErrors`, `ignoreDuringBuilds` | Broken code can ship. |
| `docs/category-api.md` | Documents `/api/categories` routes that do not exist | Misleading integration docs. |
| `src/styles/globals.css` | Unused duplicate of `src/app/globals.css` | Confusing dead asset. |
| `docs/archive/alternative-date-filtering.ts` | Dead debugging snippet with undefined symbols | Noise, not compiled into the app. |
| `scripts/archive/temp_patch.py` | One-off patch script referencing old paths | Dead tooling. |
| `scripts/test-*` | Ad-hoc probes, not an automated suite | No regression safety net. |

---

## Suggested first sprint (2 weeks)

Goal: make it safe to run a pilot in one store.

1. **SEC-01 / SEC-02 / SEC-03 / SEC-04** — authorization, real session
   validation, hardened login, one auth module.
2. **FIN-01 / FIN-02 / FIN-03** — money precision, atomic sales, stock
   movements (start with the schema + sale path).
3. **FIN-04 / POS-01** — persist cash movements and enforce one open register.
4. **QLT-01 / QLT-02 / QLT-03** — minimal tests for the above plus CI and
   typecheck/lint/build gates.
5. **RPT-01** — timezone-correct date filtering with regression tests.

Everything else can follow in priority order.

## Production definition of done

- [ ] No action mutates data without authentication and permission checks.
- [ ] Sales, stock and cash are atomic, auditable and reconciled.
- [ ] Money is stored without floating-point error.
- [ ] Fiscal documents meet the business's legal requirement.
- [ ] Automated tests and CI cover auth, sales, totals, numbering and cash close.
- [ ] Backups are automated and a restore has been proven.
- [ ] Monitoring, alerting and runbooks are in place.
- [ ] A clean production build passes with type and lint checks enabled.
