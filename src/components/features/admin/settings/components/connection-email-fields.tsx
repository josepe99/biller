import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { invalidInput } from '@/components/ui/field-error'
import { smtpDefaultsFor } from '@/lib/constants/connections'
import { cn } from '@/lib/utils'
import { text, type ConnectionConfig } from '../connection-config'
import { SettingsField } from './settings-field'

interface Props {
  cfg: ConnectionConfig
  onChange: (key: string, value: unknown) => void
  errors: { user: string; password: string }
  passwordSet: boolean
  disabled: boolean
}

/** Mailbox fields of an EMAIL connection. SMTP host/port/TLS fall back to the provider defaults. */
export function ConnectionEmailFields({ cfg, onChange, errors, passwordSet, disabled }: Props) {
  const defaults = smtpDefaultsFor(text(cfg.user))
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <SettingsField id="conn-user" label="Correo (usuario)" error={errors.user}>
        <Input
          id="conn-user"
          type="email"
          className={cn('h-9', errors.user && invalidInput)}
          placeholder="facturas@negocio.com.py"
          value={text(cfg.user)}
          disabled={disabled}
          onChange={(e) => onChange('user', e.target.value)}
        />
      </SettingsField>
      <SettingsField id="conn-password" label={`Contraseña${passwordSet ? ' · guardada' : ''}`} error={errors.password}>
        <Input
          id="conn-password"
          type="password"
          autoComplete="new-password"
          className={cn('h-9', errors.password && invalidInput)}
          placeholder={passwordSet ? 'Dejar vacío para mantener la actual' : 'Contraseña o clave de aplicación'}
          value={text(cfg.password)}
          disabled={disabled}
          onChange={(e) => onChange('password', e.target.value)}
        />
      </SettingsField>
      <SettingsField id="conn-host" label="Servidor SMTP (opcional)">
        <Input
          id="conn-host"
          className="h-9"
          placeholder={defaults.host || 'smtp.gmail.com'}
          value={text(cfg.host)}
          disabled={disabled}
          onChange={(e) => onChange('host', e.target.value)}
        />
      </SettingsField>
      <SettingsField id="conn-port" label="Puerto (opcional)">
        <Input
          id="conn-port"
          type="number"
          className="h-9"
          placeholder="587"
          value={text(cfg.port)}
          disabled={disabled}
          onChange={(e) => onChange('port', e.target.value)}
        />
      </SettingsField>
      <SettingsField id="conn-from" label="Nombre del remitente (opcional)">
        <Input
          id="conn-from"
          className="h-9"
          placeholder="Mi Negocio"
          value={text(cfg.fromName)}
          disabled={disabled}
          onChange={(e) => onChange('fromName', e.target.value)}
        />
      </SettingsField>
      <div className="flex items-center gap-2 sm:mt-5">
        <Switch
          id="conn-secure"
          checked={typeof cfg.secure === 'boolean' ? cfg.secure : defaults.secure}
          onCheckedChange={(v) => onChange('secure', v)}
          disabled={disabled}
        />
        <Label htmlFor="conn-secure" className="text-sm">TLS directo (puerto 465)</Label>
      </div>
    </div>
  )
}
