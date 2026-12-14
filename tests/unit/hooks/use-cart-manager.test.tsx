// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useCartManager } from '@/hooks/billing/useCartManager'
import { deferred, draftView, fail, fakePosApi, ok, product, withApi } from '../../helpers/fake-pos-api'

const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ toast: (...args: unknown[]) => toast(...args) }))

beforeEach(() => toast.mockClear())

const yerba = product({ id: 'p1', name: 'Yerba', price: 10000 })
const cafe = product({ id: 'p2', name: 'Cafe', price: 5000, iva: 5 })

describe('useCartManager (cart backed by the server draft)', () => {
  it('seeds the cart from the server draft and does not fetch it again', () => {
    const api = fakePosApi()
    const { result } = renderHook(
      () => useCartManager({ enabled: true, initialDraft: draftView([{ product: yerba, quantity: 2 }]) }),
      { wrapper: withApi(api) },
    )
    expect(result.current.cart).toHaveLength(1)
    expect(result.current.cart[0]).toMatchObject({ id: 'p1', quantity: 2, lineTotalWithIVA: 20000 })
    expect(result.current.cartTotals.total).toBe(20000)
    expect(api.draft.get).not.toHaveBeenCalled()
  })

  it('loads the draft from the server when none was provided and the register is open', async () => {
    const api = fakePosApi({ draft: { get: vi.fn(async () => ok(draftView([{ product: cafe, quantity: 1 }]))) } })
    const { result } = renderHook(() => useCartManager({ enabled: true }), { wrapper: withApi(api) })
    await waitFor(() => expect(result.current.cart).toHaveLength(1))
    expect(api.draft.get).toHaveBeenCalledTimes(1)
  })

  it('does not touch the server while disabled (no open cash register)', () => {
    const api = fakePosApi()
    renderHook(() => useCartManager({ enabled: false }), { wrapper: withApi(api) })
    expect(api.draft.get).not.toHaveBeenCalled()
  })

  it('adds a product optimistically, then takes the server cart', async () => {
    const gate = deferred<ReturnType<typeof ok>>()
    const api = fakePosApi({
      draft: { addItem: vi.fn(() => gate.promise as any) },
    })
    const { result } = renderHook(() => useCartManager({ enabled: true, initialDraft: null }), { wrapper: withApi(api) })

    act(() => result.current.addProductToCart(yerba))
    // visible immediately, before the server answered
    expect(result.current.cart).toMatchObject([{ id: 'p1', quantity: 1 }])
    // the call is queued (runs on the next tick), the screen does not wait for it
    await waitFor(() => expect(api.draft.addItem).toHaveBeenCalledWith('p1', 1))

    // the server says the line really has quantity 3 (e.g. added from another tab): its answer wins
    await act(async () => gate.resolve(ok(draftView([{ product: yerba, quantity: 3 }]))))
    await waitFor(() => expect(result.current.cart[0].quantity).toBe(3))
  })

  it('increments the quantity of a product already in the cart', async () => {
    const api = fakePosApi({
      draft: { addItem: vi.fn(async () => ok(draftView([{ product: yerba, quantity: 2 }]))) },
    })
    const { result } = renderHook(
      () => useCartManager({ enabled: true, initialDraft: draftView([{ product: yerba, quantity: 1 }]) }),
      { wrapper: withApi(api) },
    )
    act(() => result.current.addProductToCart(yerba))
    expect(result.current.cart[0].quantity).toBe(2)
    await waitFor(() => expect(api.draft.addItem).toHaveBeenCalledTimes(1))
  })

  it('runs server writes one at a time, in order', async () => {
    const first = deferred<any>()
    const addItem = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(ok(draftView([])))
    const api = fakePosApi({ draft: { addItem } })
    const { result } = renderHook(() => useCartManager({ enabled: true, initialDraft: null }), { wrapper: withApi(api) })

    act(() => {
      result.current.addProductToCart(yerba)
      result.current.addProductToCart(cafe)
    })
    await act(async () => {}) // let microtasks run
    expect(addItem).toHaveBeenCalledTimes(1) // the second one waits for the first
    expect(addItem).toHaveBeenNthCalledWith(1, 'p1', 1)

    await act(async () => first.resolve(ok(draftView([]))))
    await waitFor(() => expect(addItem).toHaveBeenCalledTimes(2))
    expect(addItem).toHaveBeenNthCalledWith(2, 'p2', 1)
  })

  it('shows the real error and goes back to what the server has when a write fails', async () => {
    const api = fakePosApi({
      draft: {
        addItem: vi.fn(async () => fail('DRAFT_CLOSED', 'La venta ya fue cobrada')),
        get: vi.fn(async () => ok(draftView([]))),
      },
    })
    const { result } = renderHook(() => useCartManager({ enabled: true, initialDraft: null }), { wrapper: withApi(api) })
    act(() => result.current.addProductToCart(yerba))
    await waitFor(() => expect(toast).toHaveBeenCalled())
    expect(toast.mock.calls[0][0]).toMatchObject({ description: 'La venta ya fue cobrada', variant: 'destructive' })
    await waitFor(() => expect(result.current.cart).toHaveLength(0)) // reloaded from the server
    expect(api.draft.get).toHaveBeenCalled()
  })

  it('changes a quantity (>= 1) without any password', async () => {
    const api = fakePosApi({
      draft: { setQuantity: vi.fn(async () => ok(draftView([{ product: yerba, quantity: 4 }]))) },
    })
    const { result } = renderHook(
      () => useCartManager({ enabled: true, initialDraft: draftView([{ product: yerba, quantity: 1 }]) }),
      { wrapper: withApi(api) },
    )
    act(() => result.current.handleQuantityChange('p1', 4))
    expect(result.current.cart[0].quantity).toBe(4)
    expect(result.current.pendingRemoval).toBeNull()
    await waitFor(() => expect(api.draft.setQuantity).toHaveBeenCalledWith('p1', 4))
  })

  it('asks for an admin password before removing a product and sends it with the removal', async () => {
    const setQuantity = vi
      .fn()
      .mockResolvedValueOnce(fail('ADMIN_AUTH_INVALID', 'Contraseña de administrador incorrecta.'))
      .mockResolvedValueOnce(ok(draftView([])))
    const api = fakePosApi({ draft: { setQuantity } })
    const { result } = renderHook(
      () => useCartManager({ enabled: true, initialDraft: draftView([{ product: yerba, quantity: 2 }]) }),
      { wrapper: withApi(api) },
    )

    act(() => result.current.handleRemoveItem('p1'))
    expect(result.current.pendingRemoval).toMatchObject({ productId: 'p1', fromQuantity: 2, toQuantity: 0 })
    expect(setQuantity).not.toHaveBeenCalled() // nothing is sent until the password is typed
    expect(result.current.cart).toHaveLength(1)

    let message: string | null = ''
    await act(async () => { message = await result.current.confirmRemoval('mala') })
    expect(message).toBe('Contraseña de administrador incorrecta.')
    expect(result.current.pendingRemoval).not.toBeNull() // still waiting: the cashier can retry
    expect(setQuantity).toHaveBeenLastCalledWith('p1', 0, 'mala')

    await act(async () => { message = await result.current.confirmRemoval('buena') })
    expect(message).toBeNull()
    expect(result.current.pendingRemoval).toBeNull()
    expect(result.current.cart).toHaveLength(0)
    expect(setQuantity).toHaveBeenLastCalledWith('p1', 0, 'buena')
  })

  it('cancelling a removal keeps the product', () => {
    const { result } = renderHook(
      () => useCartManager({ enabled: true, initialDraft: draftView([{ product: yerba, quantity: 1 }]) }),
      { wrapper: withApi(fakePosApi()) },
    )
    act(() => result.current.handleRemoveItem('p1'))
    act(() => result.current.cancelRemoval())
    expect(result.current.pendingRemoval).toBeNull()
    expect(result.current.cart).toHaveLength(1)
  })

  it('flushCart waits until every pending write reached the server', async () => {
    const gate = deferred<any>()
    const api = fakePosApi({ draft: { addItem: vi.fn(() => gate.promise) } })
    const { result } = renderHook(() => useCartManager({ enabled: true, initialDraft: null }), { wrapper: withApi(api) })
    act(() => result.current.addProductToCart(yerba))

    let flushed = false
    const flushing = result.current.flushCart().then(() => { flushed = true })
    await act(async () => {})
    expect(flushed).toBe(false)
    await act(async () => gate.resolve(ok(draftView([{ product: yerba, quantity: 1 }]))))
    await flushing
    expect(flushed).toBe(true)
  })
})
