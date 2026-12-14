// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { usePaymentManager } from '@/hooks/billing/usePaymentManager'
import { fail, fakePosApi, ok, withApi } from '../../helpers/fake-pos-api'

const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ toast: (...args: unknown[]) => toast(...args) }))

const reload = vi.fn()
const realLocation = window.location

beforeEach(() => {
  toast.mockClear()
  reload.mockClear()
  Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, reload } })
})
afterEach(() => Object.defineProperty(window, 'location', { configurable: true, value: realLocation }))

const setup = (api = fakePosApi()) => {
  const deps = {
    user: { id: 'u1', name: 'Cajero' },
    checkout: { id: 'c1' },
    handleGenerateInvoiceNumber: vi.fn(async () => {}),
    resetCart: vi.fn(),
    resetCustomer: vi.fn(),
    flushCart: vi.fn(async () => {}),
  }
  const hook = renderHook(() => usePaymentManager(deps), { wrapper: withApi(api) })
  return { api, deps, ...hook }
}

describe('usePaymentManager', () => {
  it('flushes the cart, charges the draft and resets the screen', async () => {
    const charge = vi.fn(async () => ok({ saleNumber: '001-001-0000042' }))
    const { result, deps } = setup(fakePosApi({ draft: { charge } }))
    const payments = [{ method: 'CASH', amount: 10000 }]

    await act(async () => { await result.current.handleConfirmPayment(payments) })

    expect(deps.flushCart).toHaveBeenCalled()
    expect(charge).toHaveBeenCalledWith(payments)
    // pending cart writes must reach the server BEFORE the charge, or the invoice could miss a product
    expect(deps.flushCart.mock.invocationCallOrder[0]).toBeLessThan(charge.mock.invocationCallOrder[0])
    expect(toast.mock.calls[0][0]).toMatchObject({ title: 'Venta cobrada', description: 'Factura 001-001-0000042' })
    expect(deps.resetCart).toHaveBeenCalled()
    expect(deps.resetCustomer).toHaveBeenCalled()
    expect(reload).toHaveBeenCalled()
  })

  it('keeps the sale on screen and shows the reason when the charge fails', async () => {
    const charge = vi.fn(async () => fail('DRAFT_EMPTY', 'No hay productos para cobrar.'))
    const { result, deps } = setup(fakePosApi({ draft: { charge } }))

    await act(async () => { await result.current.handleConfirmPayment([{ method: 'CASH', amount: 1 }]) })

    expect(toast.mock.calls[0][0]).toMatchObject({ title: 'No se pudo cobrar', description: 'No hay productos para cobrar.', variant: 'destructive' })
    expect(deps.resetCart).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })

  it('does nothing without a user or checkout', async () => {
    const api = fakePosApi()
    const deps = { user: null, checkout: null, handleGenerateInvoiceNumber: vi.fn(), resetCart: vi.fn(), resetCustomer: vi.fn(), flushCart: vi.fn() }
    const { result } = renderHook(() => usePaymentManager(deps), { wrapper: withApi(api) })
    await act(async () => { await result.current.handleConfirmPayment([{ method: 'CASH', amount: 1 }]) })
    expect(api.draft.charge).not.toHaveBeenCalled()
  })

  it('cancelling the sale clears the cart and the customer', async () => {
    const { result, deps } = setup()
    await act(async () => { await result.current.handleConfirmCancel() })
    expect(deps.resetCart).toHaveBeenCalled()
    expect(deps.resetCustomer).toHaveBeenCalled()
  })
})
