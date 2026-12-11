const currency = new Intl.NumberFormat('es-PY', {
  style: 'currency',
  currency: 'PYG',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})
const fmt = (n: number | null | undefined) => currency.format(Number(n ?? 0))

interface Item {
  id: string
  quantity: number
  unitPrice?: number | null
  total?: number | null
  /** Price before the product discount (null on sales made before discounts were stored) */
  listPrice?: number | null
  discountPercent?: number | null
  product?: { name?: string | null; barcode?: string | null; iva?: number | null; unity?: string | null } | null
}

const th =
  'sticky top-0 z-10 bg-card px-3 py-2.5 text-xs font-medium uppercase tracking-wide text-muted-foreground shadow-[inset_0_-1px_0_hsl(var(--border))]'

/** Invoice lines: same look as the billing table (old price struck through + new price in red). */
export function SaleInvoiceItems({ items = [] }: { items?: Item[] }) {
  if (items.length === 0) {
    return (
      <div className="flex h-full min-h-[12.5rem] items-center justify-center text-sm text-muted-foreground">
        No hay artículos en esta factura.
      </div>
    )
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className={`${th} text-left`}>Producto</th>
            <th className={`${th} text-center`}>Cant.</th>
            <th className={`${th} text-right`}>Precio</th>
            <th className={`${th} hidden text-center sm:table-cell`}>IVA</th>
            <th className={`${th} text-right`}>Total</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {items.map((item) => {
            const discounted = (item.discountPercent ?? 0) > 0 && item.listPrice != null
            return (
              <tr key={item.id} className="hover:bg-muted/40">
                <td className="px-3 py-2.5">
                  <p className="font-medium">{item.product?.name || '-'}</p>
                  {item.product?.barcode && (
                    <p className="font-mono text-xs text-muted-foreground">{item.product.barcode}</p>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-center tabular-nums">
                  {item.quantity}
                  {item.product?.unity && <span className="ml-1 text-xs text-muted-foreground">{item.product.unity}</span>}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {discounted ? (
                    <div className="flex flex-col items-end leading-tight">
                      <span className="text-xs text-muted-foreground line-through">{fmt(item.listPrice)}</span>
                      <span className="font-semibold text-red-600 dark:text-red-400">{fmt(item.unitPrice)}</span>
                    </div>
                  ) : (
                    fmt(item.unitPrice)
                  )}
                </td>
                <td className="hidden px-3 py-2.5 text-center text-muted-foreground sm:table-cell">
                  {item.product?.iva === 5 ? '5%' : '10%'}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums">{fmt(item.total)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
