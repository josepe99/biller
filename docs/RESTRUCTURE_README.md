# Biller — structure and routes

Application code lives in `src/`. Configuration, Prisma, scripts and public
assets stay at the repository root so their tooling keeps working.

## Directory structure

```
src/
├── app/                          # Next.js App Router
│   ├── layout.tsx                # Root layout (providers, font, CSS)
│   ├── page.tsx                  # Billing / point of sale (/)
│   ├── [saleNumber]/             # Sale detail
│   ├── stock/                    # Inventory
│   ├── customers/                # Customers
│   ├── cash-registers/           # Cash register list + detail
│   ├── login/ welcome/ unauthorized/
│   └── admin/                    # Admin area
│       ├── categories/ checkouts/ credit-notes/ invoices/
│       ├── reports/ (best-sellers, top-cashiers)
│       ├── roles/ settings/ users/
├── components/
│   ├── auth/                     # Auth provider, guards, login/logout
│   ├── checkout/                 # Cash register context and modals
│   ├── features/                 # Feature modules
│   │   ├── billing/ inventory/ sales/ customers/
│   │   └── admin/                # users, roles, settings, reports, invoices...
│   ├── layout/                   # Dashboard shell
│   └── ui/                       # shadcn/ui primitives
├── hooks/                        # Shared hooks + billing hooks
├── lib/
│   ├── actions/                  # Server actions
│   ├── controllers/              # Business logic
│   ├── datasources/              # Prisma data access
│   ├── types/ constants/ data/
│   ├── utils/                    # Auth, sessions, formatting, PDFs
│   └── prisma.ts                 # Prisma client singleton
├── middleware.ts                 # Route protection
├── settings.ts                   # Branding constants
└── styles/                       # Legacy stylesheet (unused)
```

Root folders: `prisma/` (schema + seed), `public/` (assets), `scripts/`
(maintenance/debug), `docs/` (documentation).

## Features by route

### `/` — Billing / Facturar
Cart management, product search and barcode entry, customer lookup, multi-method
payments, invoice creation and sale history.

### `/stock` — Inventory
Product CRUD, category filtering, stock levels and low-stock detection.

### `/customers` — Customers
Customer CRUD with RUC/email/phone data and purchase history.

### `/cash-registers` — Cash registers and checkouts
Open/close shifts, per-method expected vs counted cash, withdrawals, and
checkout configuration (invoice prefix/sequence).

### `/admin` — Administration
Users, roles and permissions, categories, checkout points, invoices, credit
notes, settings, and sales reports (best sellers, top cashiers).

### `/[saleNumber]` — Sale detail
Invoice view, status/notes editing and PDF download.

## Key conventions

1. **Layers** — UI (`components`) → server actions (`lib/actions`) →
   controllers (`lib/controllers`) → datasources (`lib/datasources`) → Prisma.
2. **Imports** — always use the `@/` alias, which maps to `src/`.
3. **Types** — shared domain types live in `src/lib/types`.
4. **Prisma** — schema and seed remain in `prisma/`; use the npm `db:*` scripts.

## Development

See the root [`README.md`](../README.md) for setup commands and
[`docs/BACKLOG.md`](BACKLOG.md) for the production-readiness gaps.
