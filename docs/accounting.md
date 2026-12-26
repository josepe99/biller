# Accounting base

## Stock

`Product.stock` is always the sum of the product's `StockMovement` records.

| Type | When |
|---|---|
| `INITIAL` | product created, or first `db:upgrade` of an existing database |
| `SALE` / `RETURN` | a sale is charged, cancelled or reinstated; a credit note is issued or cancelled |
| `ADJUSTMENT` | the stock is edited by hand |

- Selling is never blocked: stock may go negative.
- Sales charged before the ledger did not move stock; cancelling them does not either. Their
  credit notes do add the returned units.
- The local server (`edge/`) does not move stock. Sales it sends are applied in the cloud.

## Money

Amounts are whole guaraníes. They are stored as numbers without decimals; the IVA is rounded and
the subtotal is total minus IVA.

## Credit notes

- A line can be returned up to the quantity sold, counting all notes that are not cancelled.
- Product and price come from the sale, never from the form.
- Every issued note puts the units back in stock. For damaged goods, adjust the stock afterwards.
- A cancelled sale cannot have new credit notes.
