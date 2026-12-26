# Full reports

For plans with `fullReports` (Negocio, Negocio Pro) and users with `reports:read`:
Admin → Reportes → "Análisis del negocio" (`/admin/reports/analysis`), rendered on the server, with Excel download.

| Report | What it shows |
|---|---|
| Margen | sales, cost and margin per product |
| IVA | total, taxable base and VAT at 10% and 5% (prices include VAT) |
| Movimientos de stock | entries and exits per product, and the detail |
| Comparación | the period against the previous one (previous months for whole months) |

Cashier sales are in "Cajeros con más ventas".

## Rules (`src/lib/reports`)

- Days are Paraguayan days (UTC-3). A period is at most one year.
- Returned units (credit notes) are taken off in the period the note was issued.
- Margin uses the cost the product had when it was sold (`SaleItem.unitCost`). Older sales use today's cost, and the
  page says so. Products without cost are listed apart, not counted as profit.
- `Product.cost` is left out of every query by default (`src/lib/prisma.ts`) and sent only to who may edit products.

## Limits

- The reports read the whole period into memory: fine for a small shop, to be revisited for long periods of big ones.
- The VAT figure is a summary of sales, not the tax return: it does not include purchases.
