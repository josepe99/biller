/**
 * Data builders for integration tests. They write straight through Prisma into the throw-away
 * test database (see test-db.ts) and always set `deletedAt: null` explicitly, because on MongoDB
 * the app's `deletedAt: null` filters do NOT match documents where the field is missing.
 */
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'

let counter = 0
const next = () => ++counter

export const ADMIN_PASSWORD = 'admin-pass-123'
export const CASHIER_PASSWORD = 'cashier-pass-123'

// Low bcrypt cost: tests create many users and only need a valid $2a/$2b hash.
const hash = (plain: string) => bcrypt.hash(plain, 4)

export async function makeUser(over: { role?: 'ADMIN' | 'MANAGER' | 'CASHIER'; password?: string; email?: string } = {}) {
  const n = next()
  const role = over.role ?? 'CASHIER'
  return prisma.user.create({
    data: {
      email: over.email ?? `user${n}@test.local`,
      name: `Name${n}`,
      lastname: `Last${n}`,
      password: await hash(over.password ?? (role === 'ADMIN' ? ADMIN_PASSWORD : CASHIER_PASSWORD)),
      role,
      deletedAt: null,
    },
  })
}

/**
 * `Sale.saleNumber` is unique across the WHOLE database while each checkout numbers on its own,
 * so two checkouts must not share the same (prefix, middle). Every test checkout therefore gets
 * its own `middle` (001, 002, ...) unless one is given.
 */
export async function makeCheckout(over: { name?: string; invoiceSequence?: number; prefix?: string; middle?: string } = {}) {
  const n = next()
  return prisma.checkout.create({
    data: {
      name: over.name ?? `Caja ${n}`,
      invoiceSequence: over.invoiceSequence ?? 0,
      invoicePrefix: over.prefix ?? '001',
      invoiceMiddle: over.middle ?? String(n).padStart(3, '0'),
      deletedAt: null,
    },
  })
}

/** First invoice number a checkout will issue (sequence stored on the checkout is the LAST USED one). */
export const nextNumberOf = (c: { invoicePrefix: string; invoiceMiddle: string; invoiceSequence: number }, offset = 1) =>
  `${c.invoicePrefix}-${c.invoiceMiddle}-${String(c.invoiceSequence + offset).padStart(7, '0')}`

export async function openRegister(checkoutId: string, openedById: string, initialCash = 0) {
  return prisma.cashRegister.create({
    data: { checkoutId, openedById, initialCash, status: 'OPEN', deletedAt: null },
  })
}

export async function makeProduct(
  over: { name?: string; price?: number; iva?: 5 | 10; discount?: number; barcode?: string | null; stock?: number } = {},
) {
  const n = next()
  return prisma.product.create({
    data: {
      name: over.name ?? `Producto ${n}`,
      price: over.price ?? 10000,
      iva: over.iva ?? 10,
      discount: over.discount ?? 0,
      stock: over.stock ?? 10,
      barcode: over.barcode === undefined ? `779000${String(n).padStart(6, '0')}` : over.barcode,
      unity: 'UN',
      deletedAt: null,
    },
  })
}

export async function makeCustomer(over: { name?: string; ruc?: string | null; email?: string | null } = {}) {
  const n = next()
  return prisma.customer.create({
    data: {
      name: over.name ?? `Cliente ${n}`,
      ruc: over.ruc === undefined ? `${1000000 + n}-${n % 10}` : over.ruc,
      email: over.email ?? null,
      deletedAt: null,
    },
  })
}

/** Admin + cashier + checkout + OPEN cash register: what a cashier needs to start selling. */
export async function seedStore() {
  const admin = await makeUser({ role: 'ADMIN' })
  const cashier = await makeUser({ role: 'CASHIER' })
  const checkout = await makeCheckout({ invoiceSequence: 0 })
  const register = await openRegister(checkout.id, cashier.id)
  return { admin, cashier, checkout, register }
}
