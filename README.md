# Biller

Point-of-sale (POS) and billing system for a Paraguayan retail business: sales,
inventory, cash registers, customers, credit notes, users/roles and reports.

## Stack

| Area | Technology |
| --- | --- |
| Framework | Next.js 15 (App Router, Server Actions) |
| UI | React 18, Tailwind CSS, shadcn/ui (Radix) |
| Language | TypeScript |
| Database | MongoDB via Prisma 6 |
| Auth | Database-backed sessions + `bcryptjs` |
| PDF | `pdfkit` |

## Requirements

- Node.js 24+ (required by the barcode scanner library)
- A MongoDB instance (local or Atlas)
- npm

## Getting started

```bash
# 1. Environment variables
#    A local .env is already provided. On a fresh clone:
cp .env.example .env

# 2. Install dependencies
npm ci

# 3. Generate the Prisma client
npm run db:generate

# 4. Create collections/indexes and seed demo data
npm run db:push
npm run db:seed

# 5. Start the dev server
npm run dev
```

The app is served at <http://localhost:3000>.

### Development data (Gs / PYG)

After `npm run db:seed`, load a realistic dataset (about 175 products in 11
categories, 52 customers, 4 extra cashiers, 60 days of sales, cash registers,
credit notes and stock levels):

```bash
npm run db:seed:dev          # add data (skips sales history if sales already exist)
npm run db:seed:dev:reset    # wipe sales/cash registers/credit notes and regenerate
```

Prices are in guaraníes with IVA included (5% / 10%). The dev seed also
overwrites the base seed's dollar-priced demo products. Never run it in production.

### Demo accounts (created by the seed)

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@pos.com` | `admin123` |
| Manager | `manager@pos.com` | `manager123` |
| Cashier | `cashier@pos.com` | `cashier123` |

> These are development credentials. Do not seed known passwords in production.

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes | MongoDB connection string used by `prisma/schema.prisma`. |

`NODE_ENV` is managed automatically by Next.js. `.env` is git-ignored; commit
only `.env.example`.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Generate Prisma client and build for production |
| `npm start` | Start the production server |
| `npm run lint` | Run Next.js ESLint |
| `npm run typecheck` | Run `tsc --noEmit` |
| `npm run db:generate` | Generate the Prisma client |
| `npm run db:push` | Push the schema to MongoDB |
| `npm run db:upgrade` | Upgrade existing data and indexes (safe to repeat) |
| `npm run db:seed` | Seed permissions, roles, users and checkouts |
| `npm run db:studio` | Open Prisma Studio |

## Project structure

Application code lives in `src/`; tooling and assets stay at the repository root.

```
src/
├── app/                  # Next.js App Router routes, layout and global CSS
├── components/
│   ├── auth/             # Auth provider, guards, login/logout UI
│   ├── checkout/         # Cash register context and modals
│   ├── features/         # Feature modules (billing, inventory, admin, sales...)
│   ├── layout/           # Dashboard shell
│   └── ui/               # shadcn/ui primitives
├── hooks/                # Shared and billing hooks
├── lib/
│   ├── actions/          # Server actions (mutations/queries entry points)
│   ├── controllers/      # Business logic layer
│   ├── datasources/      # Prisma data access layer
│   ├── types/            # Domain types
│   ├── utils/            # Auth, sessions, formatting, PDF helpers
│   └── prisma.ts         # Prisma client singleton
├── middleware.ts         # Route protection
├── settings.ts           # Branding/static settings
└── styles/               # Legacy global stylesheet (unused; kept for reference)

prisma/                   # Schema and seed (stays at root for the Prisma CLI)
public/                   # Static assets and logos
scripts/                  # One-off debug/maintenance scripts
docs/                     # Project documentation and production backlog
```

## Documentation

- [`docs/BACKLOG.md`](docs/BACKLOG.md) — production-readiness backlog and known gaps.
- [`docs/AUTHENTICATION_README.md`](docs/AUTHENTICATION_README.md) — auth architecture.
- [`docs/LOGIN_README.md`](docs/LOGIN_README.md) — server-action login flow.
- [`docs/RESTRUCTURE_README.md`](docs/RESTRUCTURE_README.md) — feature/route overview.

## Status

This project is functional for development but **not production-ready** yet.
The most important gaps (authorization on server actions, transactional sales,
money precision, fiscal invoicing, tests and CI) are tracked in
[`docs/BACKLOG.md`](docs/BACKLOG.md).
