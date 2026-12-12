import { Input } from '@/components/ui/input'
import { invalidInput } from '@/components/ui/field-error'
import { POS_PROVIDER_LABELS, type PosConfig, type PosProvider } from '@/lib/constants/pos'
import { cn } from '@/lib/utils'
import { SettingsField } from './settings-field'
import type { PosFieldErrors, SetPosField } from './pos-form-types'

interface Props {
  config: PosConfig
  set: SetPosField
  errors: PosFieldErrors
  disabled: boolean
}

const selectClass = 'h-9 w-full rounded-md border bg-background px-2 text-sm'

/** Provider, environment and timeout of the POS terminal. */
export function PosGeneralFields({ config, set, errors, disabled }: Props) {
  const isSimulator = config.provider === 'simulator'
  return (
    <>
      <SettingsField id="pos-provider" label="Proveedor" className="lg:col-span-2">
        <select
          id="pos-provider"
          className={selectClass}
          value={config.provider}
          disabled={disabled}
          onChange={(e) => set('provider', e.target.value as PosProvider)}
        >
          {(Object.keys(POS_PROVIDER_LABELS) as PosProvider[]).map((p) => (
            <option key={p} value={p}>{POS_PROVIDER_LABELS[p]}</option>
          ))}
        </select>
      </SettingsField>
      <SettingsField id="pos-env" label="Ambiente">
        <select
          id="pos-env"
          className={selectClass}
          value={config.environment}
          disabled={disabled || isSimulator}
          onChange={(e) => set('environment', e.target.value as PosConfig['environment'])}
        >
          <option value="sandbox">Pruebas (sandbox)</option>
          <option value="production">Producción</option>
        </select>
      </SettingsField>
      <SettingsField id="pos-timeout" label="Espera máxima (segundos)" error={errors.timeoutSeconds}>
        <Input
          id="pos-timeout"
          type="number"
          min={10}
          max={600}
          className={cn('h-9', errors.timeoutSeconds && invalidInput)}
          aria-invalid={!!errors.timeoutSeconds}
          value={config.timeoutSeconds}
          disabled={disabled}
          onChange={(e) => set('timeoutSeconds', Number(e.target.value))}
        />
      </SettingsField>
    </>
  )
}
