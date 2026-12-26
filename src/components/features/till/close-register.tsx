import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { PriceInput } from '@/components/ui/price-input'
import { getPaymentMethodLabel, PAYMENT_METHOD_LABELS } from '@/lib/constants/payment-methods'
import type { OpenRegister } from '@/lib/offline/store'
import { closeRegister, expectedAmounts } from '@/lib/offline/till'
import { formatParaguayanCurrency } from '@/lib/utils'
import { ErrorText, Panel, useSubmit } from './till-app'
import type { Act, TillData } from './use-till'

export function CloseRegister({ act, data, register, operatorId, onDone }: {
  act: Act
  data: TillData
  register: OpenRegister
  operatorId: string
  onDone: () => void
}) {
  // A register opened in the cloud may have sales this device does not know about
  const complete = 'clientId' in register.ref
  const [expected] = useState(() => expectedAmounts(register))
  const methods = complete ? Object.keys(expected) : Object.keys(PAYMENT_METHOD_LABELS)
  const [counted, setCounted] = useState<Record<string, number>>(() => {
    const { cash: _cash, ...others } = expected
    return complete ? others : {}
  })
  const { busy, error, submit } = useSubmit()

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    const finalAmounts = Object.fromEntries(methods.map((method) => [method, counted[method] ?? 0]))
    void submit(async () => {
      await act(({ db }) => closeRegister(db.store, { cashRegisterRef: register.ref, closedById: operatorId, finalAmounts }))
      onDone()
    })
  }

  return (
    <Panel title={`Cerrar ${data.credentials!.checkout.name}`}>
      <p>
        {complete
          ? `${register.sales.length} ventas en este turno. Cuenta el dinero y escribe cuánto hay.`
          : 'Esta caja se abrió antes de pasar a este equipo: escribe cuánto hay y el sistema calcula la diferencia.'}
      </p>
      <form onSubmit={onSubmit} className="space-y-4">
        {methods.map((method) => {
          const difference = (counted[method] ?? 0) - (expected[method] ?? 0)
          return (
            <div key={method} className="space-y-1">
              <Label htmlFor={`count-${method}`}>{getPaymentMethodLabel(method)}</Label>
              <PriceInput id={`count-${method}`} placeholder="0" defaultValue={complete && method !== 'cash' ? expected[method] : ''} className="h-11" onChange={(amount) => setCounted((current) => ({ ...current, [method]: amount }))} />
              {complete && (
                <p>
                  Debería haber {formatParaguayanCurrency(expected[method])}
                  {counted[method] !== undefined && difference !== 0 && (
                    <span className="text-destructive"> · {difference < 0 ? 'faltan' : 'sobran'} {formatParaguayanCurrency(Math.abs(difference))}</span>
                  )}
                </p>
              )}
            </div>
          )
        })}
        <ErrorText>{error}</ErrorText>
        <div className="flex gap-2">
          <Button type="button" variant="outline" className="h-12 flex-1" onClick={onDone} disabled={busy}>Volver</Button>
          <Button type="submit" className="h-12 flex-1" disabled={busy}>Cerrar caja</Button>
        </div>
      </form>
    </Panel>
  )
}
