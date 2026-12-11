import { useCallback, useEffect, useRef, useState } from 'react'
import {
  calculateItemDetails,
  calculateCartTotals
} from '@/lib/utils/cart-calculations'
import { Product, CartItem } from '@/lib/types'
import {
  addSaleDraftItemAction,
  getSaleDraftAction,
  setSaleDraftItemQuantityAction,
  type DraftResult,
} from '@/lib/actions/saleDraftActions'
import type { DraftView } from '@/lib/controllers/saleDraft.controller'
import { toast } from '@/hooks/use-toast'

/** A removal (or quantity decrease) waiting for an admin password. */
export interface PendingRemoval {
  productId: string
  name: string
  fromQuantity: number
  toQuantity: number // 0 = remove the product
}

const toCart = (view: DraftView | null): CartItem[] =>
  (view?.items ?? []).map((i) => ({ ...i.product, ...calculateItemDetails(i.product, i.quantity) }))

/**
 * POS cart backed by the server-side DRAFT sale: every change is saved as it happens, so a reload
 * restores the cart. Changes apply optimistically; server calls run one at a time (in order), and
 * the server's answer replaces the local cart once nothing else is pending.
 * Changing a quantity (up or down, at least 1) is free; removing a product needs an admin password
 * (see `pendingRemoval`).
 */
export function useCartManager({
  enabled,
  initialDraft,
  onDraftLoaded,
}: {
  /** Only with an open cash register (the draft belongs to it). */
  enabled: boolean
  /** Draft already loaded on the server: seeds the cart and skips the first client fetch. */
  initialDraft?: DraftView | null
  /** Called with a draft loaded on the client (e.g. a register opened later) to restore the customer. */
  onDraftLoaded?: (draft: DraftView) => void
}) {
  const [cart, setCart] = useState<CartItem[]>(() => toCart(initialDraft ?? null))
  // The server already loaded the draft for an open register: no need to fetch it again on mount
  const skipFirstLoad = useRef(initialDraft !== undefined && enabled)
  const [lastAddedProductId, setLastAddedProductId] = useState<string | null>(null)
  const [pendingRemoval, setPendingRemoval] = useState<PendingRemoval | null>(null)

  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const pending = useRef(0)
  const onLoadedRef = useRef(onDraftLoaded)
  onLoadedRef.current = onDraftLoaded

  const reload = useCallback(async () => {
    const res = await getSaleDraftAction()
    if (res.ok) {
      setCart(toCart(res.data))
      return res.data
    }
    return null
  }, [])

  // Restore the open draft (when the server didn't, e.g. a cash register opened after the page loaded)
  useEffect(() => {
    if (!enabled) return
    if (skipFirstLoad.current) {
      skipFirstLoad.current = false
      return
    }
    reload().then((draft) => { if (draft) onLoadedRef.current?.(draft) })
  }, [enabled, reload])

  /** Runs server calls in order; applies the server's cart when the queue is idle. */
  const enqueue = (call: () => Promise<DraftResult<DraftView>>) => {
    pending.current += 1
    const task = queue.current.then(async () => {
      const res = await call().catch(() => null)
      pending.current -= 1
      if (res?.ok) {
        if (pending.current === 0) setCart(toCart(res.data))
      } else {
        toast({
          title: 'No se pudo guardar el cambio',
          description: res?.message ?? 'Sin conexión con el servidor.',
          variant: 'destructive',
        })
        if (pending.current === 0) await reload() // back to what the server really has
      }
      return res
    })
    queue.current = task
    return task
  }

  const addProductToCart = (product: Product) => {
    setCart(prevCart => {
      const existingItem = prevCart.find(item => item.id === product.id)
      if (existingItem) {
        const newQuantity = existingItem.quantity + 1
        return prevCart.map(item =>
          item.id === product.id
            ? { ...item, ...calculateItemDetails(product, newQuantity) }
            : item
        )
      } else {
        return [...prevCart, { ...product, ...calculateItemDetails(product, 1) }]
      }
    })
    setLastAddedProductId(product.id)
    setTimeout(() => setLastAddedProductId(null), 1000)
    enqueue(() => addSaleDraftItemAction(product.id, 1))
  }

  const handleQuantityChange = (id: string, newQuantity: number) => {
    const item = cart.find(i => i.id === id)
    if (!item || newQuantity === item.quantity) return
    if (newQuantity <= 0) {
      // Removing the product from the sale: ask for an admin password first
      setPendingRemoval({ productId: id, name: item.name, fromQuantity: item.quantity, toQuantity: 0 })
      return
    }
    setCart(prev => prev.map(i => (i.id === id ? { ...i, ...calculateItemDetails(i, newQuantity) } : i)))
    enqueue(() => setSaleDraftItemQuantityAction(id, newQuantity))
  }

  const handleRemoveItem = (id: string) => handleQuantityChange(id, 0)

  /** Sends the pending removal with the admin password. Returns an error message, or null when done. */
  const confirmRemoval = async (adminPassword: string): Promise<string | null> => {
    if (!pendingRemoval) return null
    const { productId, toQuantity } = pendingRemoval
    const res = await queue.current.then(() =>
      setSaleDraftItemQuantityAction(productId, toQuantity, adminPassword)
    ).catch(() => null)
    if (!res?.ok) return res?.message ?? 'Sin conexión con el servidor.'
    setCart(toCart(res.data))
    setPendingRemoval(null)
    return null
  }

  const cancelRemoval = () => setPendingRemoval(null)

  /** Resolves when every pending cart write reached the server (call before charging). */
  const flushCart = () => queue.current.then(() => undefined)

  /** Clears the local cart (after charging, the draft is already a completed sale). */
  const resetCart = () => setCart([])

  const cartTotals = calculateCartTotals(cart)

  return {
    cart,
    addProductToCart,
    handleQuantityChange,
    handleRemoveItem,
    pendingRemoval,
    confirmRemoval,
    cancelRemoval,
    resetCart,
    reloadCart: reload,
    flushCart,
    lastAddedProductId,
    cartTotals
  }
}
