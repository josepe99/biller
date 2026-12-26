/**
 * Card terminal charges are remembered on the server, so asking again never charges twice.
 */
// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const terminal = vi.hoisted(() => ({ test: vi.fn(), charge: vi.fn(), lookup: vi.fn() }))

vi.mock('@/lib/services/pos/adapters', () => ({ getPosAdapter: () => terminal }))
vi.mock('@/lib/controllers/connection.controller', () => ({
  connectionController: { getDefault: async () => ({ config: { enabled: true, timeoutSeconds: 10 } }) },
}))

import { directPosApi } from '../helpers/direct-pos-api'
import { makeCheckout, makeProduct, makeUser, openRegister } from '../helpers/factories'

const PRICE = 10_000
const approved = (code: string) => ({ status: 'approved' as const, authorizationCode: code })
const unknown = { status: 'unknown' as const }

/** A cashier with an open register and one product (10.000 Gs) in the cart. */
async function sale() {
  const cashier = await makeUser()
  const checkout = await makeCheckout()
  await openRegister(checkout.id, cashier.id)
  const product = await makeProduct({ price: PRICE, stock: 100 })
  const api = directPosApi(cashier.id)
  await api.draft.addItem(product.id)
  const pay = (amount = PRICE, slot = 0, method = 'CREDIT_CARD') =>
    api.settings.chargeWithTerminal({ method, amount, slot, invoiceNumber: '001-001-0000001' })
  return { api, pay, addOne: () => api.draft.addItem(product.id) }
}

beforeAll(() => testDb.setup(), 180_000)
afterAll(() => testDb.teardown())
beforeEach(() => {
  terminal.charge.mockReset().mockResolvedValue(approved('A1'))
  terminal.lookup.mockReset().mockResolvedValue(unknown)
})

describe('asking the terminal again', () => {
  it('returns the approval already obtained instead of charging again', async () => {
    const { pay } = await sale()
    await pay()
    terminal.charge.mockResolvedValue(approved('A2'))

    expect(await pay()).toMatchObject({ status: 'approved', authorizationCode: 'A1' })
    expect(terminal.charge).toHaveBeenCalledTimes(1)
  })

  it('asks what happened after no answer, without sending a new charge', async () => {
    const { pay } = await sale()
    terminal.charge.mockResolvedValue(unknown)
    expect((await pay()).status).toBe('unknown')
    expect((await pay()).status).toBe('unknown')

    terminal.lookup.mockResolvedValue(approved('A9'))
    expect(await pay()).toMatchObject({ status: 'approved', authorizationCode: 'A9' })

    expect(terminal.charge).toHaveBeenCalledTimes(1)
    expect(terminal.lookup.mock.calls[0][0]).toBe(terminal.charge.mock.calls[0][0].attemptKey)
  })

  it('treats a terminal that fails mid-charge as unanswered', async () => {
    const { pay } = await sale()
    terminal.charge.mockRejectedValue(new Error('socket closed'))
    expect((await pay()).status).toBe('unknown')
    await pay()
    expect(terminal.charge).toHaveBeenCalledTimes(1)
  })

  it('stops waiting at the configured time and reports it as unanswered', async () => {
    const { pay } = await sale()
    terminal.charge.mockReturnValue(new Promise(() => {}))
    expect((await pay()).status).toBe('unknown')
  }, 30_000)

  it('charges again when the terminal says it never got the request', async () => {
    const { pay } = await sale()
    terminal.charge.mockResolvedValueOnce(unknown)
    await pay()
    terminal.lookup.mockResolvedValue({ status: 'error' })

    expect((await pay()).status).toBe('approved')
    expect(terminal.charge).toHaveBeenCalledTimes(2)
  })

  it('charges again after a decline, as a new attempt', async () => {
    const { pay } = await sale()
    terminal.charge.mockResolvedValueOnce({ status: 'declined' })
    expect((await pay()).status).toBe('declined')

    expect((await pay()).status).toBe('approved')
    const [first, second] = terminal.charge.mock.calls.map(([request]) => request.attemptKey)
    expect(second).not.toBe(first)
  })

  it('sends one charge when the button is pressed twice at once', async () => {
    const { pay } = await sale()
    const results = await Promise.all([pay(), pay()])

    expect(terminal.charge).toHaveBeenCalledTimes(1)
    expect(results.map((r) => r.status)).toContain('approved')
  })
})

describe('charges of one sale', () => {
  it('charges two equal split payments separately', async () => {
    const { pay, addOne } = await sale()
    await addOne()
    await pay(PRICE, 0)
    await pay(PRICE, 1)
    expect(terminal.charge).toHaveBeenCalledTimes(2)
  })

  it('refuses a charge that would take more than the sale total', async () => {
    const { pay, addOne } = await sale()
    await pay(PRICE)
    await addOne() // the sale is now 20.000 and 10.000 is already on the card

    const result = await pay(PRICE * 2)
    expect(result.status).toBe('error')
    expect(result.message).toContain('10.000')
    expect(terminal.charge).toHaveBeenCalledTimes(1)

    expect((await pay(PRICE, 1)).status).toBe('approved') // the difference
  })

  it('also counts a charge that has no answer yet', async () => {
    const { pay } = await sale()
    terminal.charge.mockResolvedValue(unknown)
    await pay(PRICE, 0, 'CREDIT_CARD')

    expect((await pay(PRICE, 0, 'DEBIT_CARD')).status).toBe('error')
    expect(terminal.charge).toHaveBeenCalledTimes(1)
  })

  it('does not reach the terminal without a sale in progress', async () => {
    const api = directPosApi((await makeUser()).id)
    const result = await api.settings.chargeWithTerminal({ method: 'CREDIT_CARD', amount: PRICE, invoiceNumber: 'x' })
    expect(result.status).toBe('error')
    expect(terminal.charge).not.toHaveBeenCalled()
  })
})
