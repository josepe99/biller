import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Minus, Plus, Printer, Trash2 } from 'lucide-react'
import { ScanButton } from '@/components/ui/barcode-scanner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PriceInput } from '@/components/ui/price-input'
import { getPaymentMethodLabel } from '@/lib/constants/payment-methods'
import type { TillCustomer, TillProduct } from '@/lib/offline/device-db'
import type { OpenRegister } from '@/lib/offline/store'
import { addCustomer, priceLines, recordSale, type Ref } from '@/lib/offline/till'
import { formatParaguayanCurrency } from '@/lib/utils'
import { ErrorText, useSubmit } from './till-app'
import type { Act, TillData } from './use-till'

const CART = 'biller-till-cart'
const METHODS = ['CASH', 'DEBIT_CARD', 'CREDIT_CARD', 'QR_PAYMENT', 'BANK_TRANSFER', 'TIGO_MONEY', 'PERSONAL_PAY', 'CHEQUE', 'OTHER']
const SHOWN = 60

type Cart = { id: string; quantity: number }[]
type Customer = { name: string; ruc: string | null; id?: string }

interface Receipt {
  saleNumber: string
  createdAt: Date
  lines: { name: string; quantity: number; total: number }[]
  total: number
  method: string
  change: number
  customer: Customer | null
}

/** The sale being made survives closing the app by accident. */
function useCart() {
  const [cart, setCart] = useState<Cart>(() => {
    try {
      return JSON.parse(localStorage.getItem(CART) ?? '[]')
    } catch {
      return []
    }
  })
  useEffect(() => localStorage.setItem(CART, JSON.stringify(cart)), [cart])
  return [cart, setCart] as const
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

export function SellScreen({ act, data, register, operator, checkout }: {
  act: Act
  data: TillData
  register: OpenRegister
  operator: { id: string; name: string }
  checkout: { id: string; name: string }
}) {
  const [cart, setCart] = useCart()
  const [search, setSearch] = useState('')
  const [notFound, setNotFound] = useState<string | null>(null)
  const [charging, setCharging] = useState(false)
  const [receipt, setReceipt] = useState<Receipt | null>(null)

  const byId = useMemo(() => new Map(data.products.map((product) => [product.id, product])), [data.products])
  const lines = cart.flatMap(({ id, quantity }) => {
    const product = byId.get(id)
    return product ? [{ product, quantity }] : []
  })
  const { items, totals } = priceLines(lines)

  const found = useMemo(() => {
    const words = plain(search).split(/\s+/).filter(Boolean)
    return data.products
      .filter((product) => words.every((word) => plain(product.name).includes(word) || product.barcode?.includes(word)))
      .slice(0, SHOWN)
  }, [data.products, search])

  const change = (id: string, by: number) =>
    setCart((current) => {
      const line = current.find((entry) => entry.id === id)
      if (!line) return by > 0 ? [...current, { id, quantity: by }] : current
      return current.map((entry) => (entry === line ? { id, quantity: entry.quantity + by } : entry)).filter((entry) => entry.quantity > 0)
    })

  const add = (product: TillProduct) => {
    change(product.id, 1)
    setSearch('')
    setNotFound(null)
  }
  const addCode = (code: string) => {
    const product = data.products.find((entry) => entry.barcode === code)
    if (product) add(product)
    else setNotFound(code)
  }
  const onSearch = (event: FormEvent) => {
    event.preventDefault()
    const text = search.trim()
    if (!text) return
    if (found.length === 1) add(found[0])
    else addCode(text)
  }

  const charge = async (payment: { method: string; voucher: string; received: number }, customer: Customer | null) => {
    const sale = await act(async ({ db }) => {
      const customerRef: Ref | null = !customer
        ? null
        : customer.id
          ? { cloudId: customer.id }
          : await addCustomer(db.store, { name: customer.name, ruc: customer.ruc! })
      return recordSale(db.store, {
        checkoutId: checkout.id,
        userId: operator.id,
        cashRegisterRef: register.ref,
        customerRef,
        lines,
        // What enters the register is the total: the change goes back out
        payments: [{ method: payment.method, amount: totals.total, voucherIdentifier: payment.voucher || null }],
      })
    })
    setCart([])
    setCharging(false)
    setReceipt({
      saleNumber: sale.saleNumber,
      createdAt: new Date(),
      lines: lines.map(({ product, quantity }, index) => ({ name: product.name, quantity, total: items[index].total })),
      total: totals.total,
      method: payment.method,
      change: payment.method === 'CASH' ? Math.max(0, payment.received - totals.total) : 0,
      customer,
    })
  }

  if (receipt) return <SaleDone receipt={receipt} business={data.business?.name} cashier={operator.name} onNext={() => setReceipt(null)} />

  return (
    <main className="grid flex-1 gap-4 p-3 md:grid-cols-[1fr_22rem]">
      <section className="space-y-3">
        <form onSubmit={onSearch} className="flex gap-2">
          <Input value={search} onChange={(event) => { setSearch(event.target.value); setNotFound(null) }} placeholder="Buscar por nombre o código" aria-label="Buscar producto" className="h-11" autoFocus />
          <ScanButton onScan={addCode} className="h-11" />
        </form>
        {notFound && <ErrorText>No hay ningún producto con el código {notFound}.</ErrorText>}
        {data.products.length === 0 && <p className="text-sm text-muted-foreground">Todavía no se descargaron productos. Conéctate a internet un momento.</p>}
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {found.map((product) => (
            <li key={product.id}>
              <button type="button" onClick={() => add(product)} className="flex h-full w-full flex-col justify-between rounded-md border p-3 text-left hover:bg-accent">
                <span className="line-clamp-2 text-sm">{product.name}</span>
                <span className="mt-1 font-semibold">{formatParaguayanCurrency(priceLines([{ product, quantity: 1 }]).totals.total)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3 pb-24 md:pb-0" aria-label="Venta actual">
        <ul className="divide-y rounded-md border">
          {lines.length === 0 && <li className="p-4 text-center text-sm text-muted-foreground">Agrega productos para vender.</li>}
          {lines.map(({ product, quantity }, index) => (
            <li key={product.id} className="flex items-center gap-2 p-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block truncate">{product.name}</span>
                <span className="font-medium">{formatParaguayanCurrency(items[index].total)}</span>
              </span>
              <Button size="icon" variant="outline" className="h-9 w-9" aria-label={`Quitar uno de ${product.name}`} onClick={() => change(product.id, -1)}><Minus className="h-4 w-4" /></Button>
              <span className="w-6 text-center">{quantity}</span>
              <Button size="icon" variant="outline" className="h-9 w-9" aria-label={`Agregar uno de ${product.name}`} onClick={() => change(product.id, 1)}><Plus className="h-4 w-4" /></Button>
              <Button size="icon" variant="ghost" className="h-9 w-9" aria-label={`Quitar ${product.name}`} onClick={() => change(product.id, -quantity)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
            </li>
          ))}
        </ul>
        {data.numbersLeft === 0 && <ErrorText>No quedan números de factura. Conéctate a internet para seguir vendiendo.</ErrorText>}
        <div className="fixed inset-x-0 bottom-0 border-t bg-background p-3 md:static md:border-0 md:p-0">
          <Button className="h-14 w-full bg-orange-500 text-lg text-white hover:bg-orange-600" disabled={lines.length === 0 || data.numbersLeft === 0} onClick={() => setCharging(true)}>
            Cobrar {formatParaguayanCurrency(totals.total)}
          </Button>
        </div>
      </section>

      <Dialog open={charging} onOpenChange={setCharging}>
        <DialogContent className="max-h-[95dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cobrar {formatParaguayanCurrency(totals.total)}</DialogTitle>
            <DialogDescription>Con tarjeta o QR, cobra primero en tu aparato y después confirma aquí.</DialogDescription>
          </DialogHeader>
          <ChargeForm total={totals.total} customers={data.customers} onCharge={charge} />
        </DialogContent>
      </Dialog>
    </main>
  )
}

function ChargeForm({ total, customers, onCharge }: {
  total: number
  customers: TillCustomer[]
  onCharge: (payment: { method: string; voucher: string; received: number }, customer: Customer | null) => Promise<void>
}) {
  const [method, setMethod] = useState('CASH')
  const [voucher, setVoucher] = useState('')
  const [received, setReceived] = useState(0)
  const [ruc, setRuc] = useState('')
  const [name, setName] = useState('')
  const { busy, error, submit } = useSubmit()

  const known = customers.find((customer) => customer.ruc && customer.ruc === ruc.trim())
  const missingName = !!ruc.trim() && !known && !name.trim()
  const short = method === 'CASH' && received > 0 && received < total

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    const customer = known ?? (ruc.trim() ? { name: name.trim(), ruc: ruc.trim() } : null)
    void submit(() => onCharge({ method, voucher: method === 'CASH' ? '' : voucher.trim(), received }, customer))
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Forma de pago">
        {METHODS.map((option) => (
          <Button key={option} type="button" role="radio" aria-checked={method === option} variant={method === option ? 'default' : 'outline'} className="h-auto min-h-11 whitespace-normal px-2 text-xs" onClick={() => setMethod(option)}>
            {getPaymentMethodLabel(option)}
          </Button>
        ))}
      </div>
      {method === 'CASH' ? (
        <div className="space-y-1">
          <Label htmlFor="received">Recibido (opcional)</Label>
          <PriceInput id="received" placeholder={formatParaguayanCurrency(total)} className="h-11" onChange={setReceived} />
          {received >= total && <p className="text-lg font-semibold">Vuelto {formatParaguayanCurrency(received - total)}</p>}
          {short && <ErrorText>Faltan {formatParaguayanCurrency(total - received)}.</ErrorText>}
        </div>
      ) : (
        <div className="space-y-1">
          <Label htmlFor="voucher">Número de comprobante (opcional)</Label>
          <Input id="voucher" value={voucher} onChange={(event) => setVoucher(event.target.value)} className="h-11" />
        </div>
      )}
      <div className="space-y-1">
        <Label htmlFor="ruc">RUC o CI del cliente (opcional)</Label>
        <Input id="ruc" value={ruc} onChange={(event) => setRuc(event.target.value)} className="h-11" autoComplete="off" />
        {known && <p className="text-sm">{known.name}</p>}
      </div>
      {ruc.trim() && !known && (
        <div className="space-y-1">
          <Label htmlFor="customer-name">Nombre del cliente nuevo</Label>
          <Input id="customer-name" value={name} onChange={(event) => setName(event.target.value)} className="h-11" autoComplete="off" />
        </div>
      )}
      <ErrorText>{error}</ErrorText>
      <Button type="submit" className="h-12 w-full" disabled={busy || short || missingName}>{busy ? 'Guardando…' : 'Confirmar venta'}</Button>
    </form>
  )
}

function SaleDone({ receipt, business, cashier, onNext }: { receipt: Receipt; business?: string; cashier: string; onNext: () => void }) {
  return (
    <main className="mx-auto w-full max-w-sm space-y-4 p-6">
      <div className="space-y-1 text-center print:hidden">
        <h1 className="text-xl font-semibold text-green-700 dark:text-green-400">Venta guardada</h1>
        {receipt.change > 0 && <p className="text-2xl font-bold">Vuelto {formatParaguayanCurrency(receipt.change)}</p>}
      </div>
      <section className="space-y-2 rounded-md border p-4 text-sm print:border-0 print:p-0" data-testid="receipt">
        {business && <p className="text-center font-semibold">{business}</p>}
        <p>Venta {receipt.saleNumber}<br />{receipt.createdAt.toLocaleString('es-PY')}<br />Cajero: {cashier}</p>
        {receipt.customer && <p>{receipt.customer.name}<br />{receipt.customer.ruc}</p>}
        <ul className="border-y py-2">
          {receipt.lines.map((line, index) => (
            <li key={index} className="flex justify-between gap-2"><span>{line.quantity} × {line.name}</span><span>{formatParaguayanCurrency(line.total)}</span></li>
          ))}
        </ul>
        <p className="flex justify-between font-semibold"><span>Total</span><span>{formatParaguayanCurrency(receipt.total)}</span></p>
        <p>{getPaymentMethodLabel(receipt.method)}</p>
      </section>
      <div className="flex gap-2 print:hidden">
        <Button variant="outline" className="h-12" onClick={() => window.print()}><Printer className="mr-1 h-4 w-4" /> Imprimir</Button>
        <Button className="h-12 flex-1" autoFocus onClick={onNext}>Nueva venta</Button>
      </div>
    </main>
  )
}
