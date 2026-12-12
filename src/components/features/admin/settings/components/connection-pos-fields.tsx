import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { POS_PROVIDER_LABELS } from '@/lib/constants/pos'
import { text, type ConnectionConfig } from '../connection-config'
import { SettingsField } from './settings-field'

interface Props {
  cfg: ConnectionConfig
  onChange: (key: string, value: unknown) => void
  privateKeySet: boolean
  disabled: boolean
}

/** Terminal fields of a POS connection. The private key is write-only. */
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

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
    </div>
  )
}
