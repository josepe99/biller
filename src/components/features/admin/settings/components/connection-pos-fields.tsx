import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { POS_PROVIDER_LABELS, type PosMethod } from '@/lib/constants/pos'
import { asObject, text, type ConnectionConfig } from '../connection-config'
import { PosMethodsToggles } from './pos-methods-toggles'
import { SettingsField } from './settings-field'

interface Props {
  cfg: ConnectionConfig
  onChange: (key: string, value: unknown) => void
  privateKeySet: boolean
  disabled: boolean
}

/**
 * Terminal fields of a POS connection. When enabled, choosing one of the selected methods in
 * "Confirmar pago" sends the amount to the terminal and saves the approval code as the voucher.
 * The private key is write-only.
 */
export function ConnectionPosFields({ cfg, onChange, privateKeySet, disabled }: Props) {
  const plain = (id: string, label: string, key: string, type?: string, placeholder?: string) => (
    <SettingsField id={id} label={label}>
      <Input
        id={id}
        type={type}
        className="h-9"
        placeholder={placeholder}
        value={text(cfg[key])}
        disabled={disabled}
        onChange={(e) => onChange(key, e.target.value)}
      />
    </SettingsField>
  )

  // Unset values mean "on": a new POS connection sends every method to the terminal
  const enabled = cfg.enabled !== false
  const storedMethods = asObject(cfg.methods)
  const methods = {
    CREDIT_CARD: storedMethods.CREDIT_CARD !== false,
    DEBIT_CARD: storedMethods.DEBIT_CARD !== false,
    QR_PAYMENT: storedMethods.QR_PAYMENT !== false,
  } satisfies Record<PosMethod, boolean>

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="flex items-center gap-2 sm:col-span-2">
        <Switch
          id="conn-pos-enabled"
          checked={enabled}
          disabled={disabled}
          onCheckedChange={(v) => onChange('enabled', v)}
        />
        <Label htmlFor="conn-pos-enabled" className="text-sm">
          Enviar cobros al terminal
        </Label>
      </div>
      <SettingsField id="conn-provider" label="Proveedor">
        <Select
          value={text(cfg.provider) === 'bancard' ? 'bancard' : 'simulator'}
          onValueChange={(v) => onChange('provider', v)}
          disabled={disabled}
        >
          <SelectTrigger id="conn-provider" className="h-9"><SelectValue /></SelectTrigger>
          <SelectContent>
            {(Object.keys(POS_PROVIDER_LABELS) as (keyof typeof POS_PROVIDER_LABELS)[]).map((p) => (
              <SelectItem key={p} value={p}>{POS_PROVIDER_LABELS[p]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsField>
      <SettingsField id="conn-env" label="Ambiente">
        <Select
          value={text(cfg.environment) === 'production' ? 'production' : 'sandbox'}
          onValueChange={(v) => onChange('environment', v)}
          disabled={disabled}
        >
          <SelectTrigger id="conn-env" className="h-9"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="sandbox">Pruebas (sandbox)</SelectItem>
            <SelectItem value="production">Producción</SelectItem>
          </SelectContent>
        </Select>
      </SettingsField>
      {plain('conn-baseurl', 'URL de la API', 'baseUrl')}
      {plain('conn-terminal', 'Terminal / comercio', 'terminalId')}
      {plain('conn-public', 'Clave pública', 'publicKey')}
      <SettingsField id="conn-private" label={`Clave privada${privateKeySet ? ' · guardada' : ''}`}>
        <Input
          id="conn-private"
          type="password"
          autoComplete="new-password"
          className="h-9"
          placeholder={privateKeySet ? 'Dejar vacío para mantener la actual' : ''}
          value={text(cfg.privateKey)}
          disabled={disabled}
          onChange={(e) => onChange('privateKey', e.target.value)}
        />
      </SettingsField>
      {plain('conn-timeout', 'Espera máxima (segundos)', 'timeoutSeconds', 'number', '90')}
      <div className="sm:col-span-2">
        <PosMethodsToggles
          methods={methods}
          onChange={(next) => onChange('methods', next)}
          disabled={disabled || !enabled}
        />
      </div>
    </div>
  )
}
