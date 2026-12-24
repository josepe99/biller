# Multi-company

One database, every record carries `companyId`. The filter lives in one place
(`src/lib/tenant/scope.ts`), applied by the `prisma` client of `src/lib/prisma.ts`.

## Rules when writing code

- Use `prisma`. Never pass or set `companyId`: it is added to every query and new record.
- The company comes from the session cookie. Work without a request (jobs, `after()`, sync)
  must run inside `runAsCompany(companyId, ...)`; with no company, queries throw.
- Names, barcodes, RUC and invoice numbers are unique **per company**: query them with
  `findFirst`, not `findUnique`. User emails are unique across companies.
- Shared by all companies: the permission catalog and one-time pairing codes.
- `unscopedPrisma` and raw commands are allow-listed in `tests/unit/tenant-guard.test.ts`.

## New company

There is no self-service signup:

```sh
npm run company:create -- "Store name" admin@store.com "Name" "Lastname"
```

## Upgrading an existing single-company database

Back it up first, then:

```sh
npm run db:migrate:multi-company -- "Store name"   # gives every record to one company
npm run db:push -- --accept-data-loss              # replaces the global unique indexes
```

The flag is needed because the unique indexes change; no records are removed.
Images uploaded before the upgrade must be uploaded again (the business logo), since files are
now stored under `companies/<companyId>/`.
