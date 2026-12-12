import { Switch } from '@/components/ui/switch'
import type { PosConfig } from '@/lib/constants/pos'
import { getPaymentMethodLabel } from '@/lib/constants/payment-methods'
import { POS_TERMINAL_METHODS } from './pos-form-types'

interface Props {
  methods: PosConfig['methods']
  onChange: (methods: PosConfig['methods']) => void
  disabled: boolean
}

/** One switch per payment method that is sent to the terminal. */
export function PosMethodsToggles({ methods, onChange, disabled }: Props) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <span className="text-xs text-muted-foreground">Enviar al terminal:</span>
      {POS_TERMINAL_METHODS.map((m) => (
        <label key={m} className="flex items-center gap-2 text-sm">
          <Switch
            checked={methods[m]}
            disabled={disabled}
            onCheckedChange={(v) => onChange({ ...methods, [m]: v })}
          />
          {getPaymentMethodLabel(m)}
        </label>
      ))}
    </div>
  )
}
