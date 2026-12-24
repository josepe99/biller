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

Back it up first. Both Docker stacks upgrade on their own when started
(`docker compose up -d --build`). Without Docker:

```sh
npm run db:upgrade
```

It gives every record without a company to the first company (`Mi comercio` if there is none;
to choose the name, run `npm run db:migrate:multi-company -- "Store name"` first) and then
replaces the global unique indexes. Running it again changes nothing.

`db:upgrade` passes `--accept-data-loss` because Prisma requires it when unique indexes change.
On MongoDB, `prisma db push` does not remove documents.

Images uploaded before the upgrade must be uploaded again (the business logo), since files are
now stored under `companies/<companyId>/`.
