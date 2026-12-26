# Plans and subscriptions

Everything is edited directly in the database; no deploy is needed.

## Plan catalog (`Plan` collection)

Price, included users, extra user price, e-invoice quota, overage price and features
(`customRoles`, `fullReports`, `mcp`). New databases get the values of `src/lib/plans/plans.ts`;
`db:upgrade` adds missing plans and never overwrites edited ones.

## A company's subscription (`Company` collection)

| Field | Values |
|---|---|
| `planCode` | `EMPRENDEDOR`, `NEGOCIO`, `NEGOCIO_PRO` |
| `subscriptionStatus` | `ACTIVE`; anything else is treated as cancelled |
| `extraUsers` | highest number of users above the plan since the last payment (filled by the app) |
| `nextChargeGs` | amount of the next payment: plan price plus extra users (filled by the app) |

```js
db.Company.updateOne({ name: 'Store' }, { $set: { subscriptionStatus: 'CANCELLED' } })
```

Changes apply on the next request.

## What to collect

```sh
npm run billing                      # plan, users and amount of the next payment per company
npm run billing -- paid <companyId>  # after collecting
```

With Docker: `docker compose run --rm init npm run billing`. The same amount is in
`Company.nextChargeGs`. Running `billing` recalculates it, so run it after editing a price or a
plan by hand. After `paid`, only the extra users still active are charged.

## Rules

- **Included users:** active users only. Where the plan does not sell extra users, creating or
  reactivating one over the limit is refused. After a downgrade nobody is deactivated.
- **Extra users (Negocio):** anyone allowed to create users can add them after accepting the
  warning that they are charged in the next monthly payment. Deactivating one does not remove it
  from the pending payment.
- **Cancelled:** signing in, reading and exporting work; changes are refused. Work that runs
  without a user session (pending deliveries, sales synced by a local server) still runs.
- **Fixed roles:** plans without `customRoles` cannot create or edit roles.
- **Reports:** sales per cashier needs `fullReports`.
- **E-invoice quota:** counted on the server, once per sale (`InvoiceUsage`), in the month
  (Paraguay time) the document is issued. From 80% the shop's admins see a warning. Above the
  quota invoicing continues and each one costs `overagePriceGs`, charged up to twice the quota;
  `billing` marks those companies with `pastCap`. A finished month is added to `nextChargeGs` and
  settled by `paid` (`Company.overageBilledThrough`). Past months use the plan's current values.
  **Nothing calls `recordInvoice` yet:** it is connected when the POS issues e-invoices (phase 4).
- `mcp` is stored but not enforced yet.

New companies start on Emprendedor unless a plan is given:
`npm run company:create -- "Store" admin@store.com "Name" "Lastname" NEGOCIO`.
Companies that existed before plans are on Negocio Pro.
