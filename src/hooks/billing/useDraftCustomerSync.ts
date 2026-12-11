import { useEffect, useRef } from 'react'
import { setSaleDraftCustomerAction } from '@/lib/actions/saleDraftActions'
import { toast } from '@/hooks/use-toast'

/**
 * Saves the selected customer on the open draft sale, only when it really changes.
 * Clearing the customer while the cart is empty does nothing (no empty draft for "no customer").
 * `markSaved` records a customer that already is on the draft (restored from the server).
 */
export function useDraftCustomerSync({
  enabled,
  customerId,
  cartIsEmpty,
  initialCustomerId,
}: {
  enabled: boolean
  customerId: string | null
  cartIsEmpty: boolean
  initialCustomerId: string | null
}) {
  const savedCustomerId = useRef<string | null>(initialCustomerId)

  useEffect(() => {
    if (!enabled) return
    if (customerId === savedCustomerId.current) return
    if (!customerId && cartIsEmpty) return
    savedCustomerId.current = customerId
    setSaleDraftCustomerAction(customerId).then((res) => {
      if (!res.ok) toast({ title: 'No se pudo guardar el cliente', description: res.message, variant: 'destructive' })
    })
  }, [customerId, enabled]) // eslint-disable-line react-hooks/exhaustive-deps

  return {
    markSaved: (id: string | null) => {
      savedCustomerId.current = id
    },
  }
}
