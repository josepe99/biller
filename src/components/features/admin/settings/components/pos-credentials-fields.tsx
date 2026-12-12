import { Input } from '@/components/ui/input'
import { invalidInput } from '@/components/ui/field-error'
import type { PosConfig } from '@/lib/constants/pos'
import { cn } from '@/lib/utils'
import { SettingsField } from './settings-field'
import type { PosFieldErrors, SetPosField } from './pos-form-types'

interface Props {
  config: PosConfig
  set: SetPosField
  errors: PosFieldErrors
  privateKeySet: boolean
  disabled: boolean
}

/** API URL, terminal id and keys of a real (non-simulator) POS provider. */
export function PosCredentialsFields({ config, set, errors, privateKeySet, disabled }: Props) {
  const inputClass = (key: keyof PosFieldErrors) => cn('h-9', errors[key] && invalidInput)
  return (
    <>
      <SettingsField id="pos-url" label="URL base de la API" error={errors.baseUrl} className="sm:col-span-2">
        <Input
          id="pos-url"
          className={inputClass('baseUrl')}
          aria-invalid={!!errors.baseUrl}
          placeholder="https://..."
          value={config.baseUrl}
          disabled={disabled}
          onChange={(e) => set('baseUrl', e.target.value)}
        />
      </SettingsField>
      <SettingsField id="pos-terminal" label="ID de terminal / comercio" error={errors.terminalId}>
        <Input
          id="pos-terminal"
          className={inputClass('terminalId')}
          aria-invalid={!!errors.terminalId}
          value={config.terminalId}
          disabled={disabled}
          onChange={(e) => set('terminalId', e.target.value)}
        />
      </SettingsField>
      <SettingsField id="pos-public" label="Clave pública" error={errors.publicKey}>
        <Input
          id="pos-public"
          className={inputClass('publicKey')}
          aria-invalid={!!errors.publicKey}
          value={config.publicKey}
          disabled={disabled}
          onChange={(e) => set('publicKey', e.target.value)}
        />
      </SettingsField>
      <SettingsField
        id="pos-private"
        label={<>Clave privada {privateKeySet && <span className="text-green-600 dark:text-green-400">· guardada</span>}</>}
        error={errors.privateKey}
        className="sm:col-span-2"
      >
        <Input
          id="pos-private"
          type="password"
          autoComplete="new-password"
          className={inputClass('privateKey')}
          aria-invalid={!!errors.privateKey}
          placeholder={privateKeySet ? 'Dejar vacío para mantener la actual' : 'Pegar clave privada'}
          value={config.privateKey}
          disabled={disabled}
          onChange={(e) => set('privateKey', e.target.value)}
        />
      </SettingsField>
    </>
  )
}
