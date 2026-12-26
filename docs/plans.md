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
| `extraUsers` | paid users above the plan (only where the plan sells them) |

```js
db.Company.updateOne({ name: 'Store' }, { $set: { subscriptionStatus: 'CANCELLED' } })
```

Changes apply on the next request.

## Rules

- **User limit:** active users only. Creating or reactivating a user over the limit is refused.
  After a downgrade nobody is deactivated automatically.
- **Cancelled:** signing in, reading and exporting work; changes are refused. Work that runs
  without a user session (pending deliveries, sales synced by a local server) still runs.
- **Fixed roles:** plans without `customRoles` cannot create or edit roles.
- **Reports:** sales per cashier needs `fullReports`.
- `invoiceQuota`, `overagePriceGs` and `mcp` are stored but not enforced yet.

New companies start on Emprendedor unless a plan is given:
`npm run company:create -- "Store" admin@store.com "Name" "Lastname" NEGOCIO`.
Companies that existed before plans are on Negocio Pro.
