'use client'

import { useEffect, useState } from 'react'
import type { Connection } from '@prisma/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { FieldError, invalidInput } from '@/components/ui/field-error'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  CONNECTION_TYPES,
  CONNECTION_TYPE_LABELS,
  smtpDefaultsFor,
  type ConnectionTypeName,
} from '@/lib/constants/connections'
import { POS_METHODS, POS_PROVIDER_LABELS } from '@/lib/constants/pos'
import { SECRET_MASK } from '@/lib/utils/secrets'
import { cn } from '@/lib/utils'

export interface ConnectionFormValues {
  id?: string
  type: ConnectionTypeName
  name: string
  description: string
  isDefault: boolean
  config: Record<string, unknown>
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** null = create */
  connection: Connection | null
  saving: boolean
  onSubmit: (values: ConnectionFormValues) => void
}

const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
const text = (value: unknown) => (typeof value === 'string' ? value : value == null ? '' : String(value))

/** Create / edit a connection. Fields depend on the type; PRINTER and OTHER take free JSON. */
export function ConnectionFormDialog({ open, onOpenChange, connection, saving, onSubmit }: Props) {
  const editing = !!connection
  const [type, setType] = useState<ConnectionTypeName>('EMAIL')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [isDefault, setIsDefault] = useState(false)
  const [cfg, setCfg] = useState<Record<string, unknown>>({})
  const [json, setJson] = useState('{}')
  const [submitted, setSubmitted] = useState(false)

  const stored = asObject(connection?.config)
  const passwordSet = stored.password === SECRET_MASK
  const privateKeySet = stored.privateKey === SECRET_MASK

  // Load the form each time the dialog opens
  useEffect(() => {
    if (!open) return
    setSubmitted(false)
    if (connection) {
      const config = asObject(connection.config)
      setType(connection.type as ConnectionTypeName)
      setName(connection.name)
      setDescription(connection.description ?? '')
      setIsDefault(connection.isDefault)
      // Secrets arrive masked: show them empty ("keep the current one")
      setCfg({ ...config, password: '', privateKey: '' })
      setJson(JSON.stringify(config, null, 2))
    } else {
      setType('EMAIL')
      setName('')
      setDescription('')
      setIsDefault(false)
      setCfg({})
      setJson('{}')
    }
  }, [open, connection])

  const set = (key: string, value: unknown) => setCfg((prev) => ({ ...prev, [key]: value }))
  const usesJson = type === 'PRINTER' || type === 'OTHER'

  let jsonError = ''
  let parsedJson: Record<string, unknown> = {}
  if (usesJson) {
    try {
      const parsed = JSON.parse(json || '{}')
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) parsedJson = parsed
      else jsonError = 'Debe ser un objeto JSON, por ejemplo { "host": "192.168.0.10" }.'
    } catch {
      jsonError = 'JSON no válido.'
    }
  }

  const errors = {
    name: name.trim() ? '' : 'El nombre es obligatorio.',
    user:
      type !== 'EMAIL' ? '' : !text(cfg.user).trim() ? 'El correo es obligatorio.' : !isEmail(text(cfg.user).trim()) ? 'El correo no es válido.' : '',
    password: type === 'EMAIL' && !text(cfg.password) && !passwordSet ? 'La contraseña es obligatoria.' : '',
    json: jsonError,
  }
  const hasErrors = Object.values(errors).some(Boolean)
  const show = (key: keyof typeof errors) => (submitted && errors[key]) || ''

  const submit = () => {
    setSubmitted(true)
    if (hasErrors) return
    let config: Record<string, unknown>
    if (type === 'EMAIL') {
      const user = text(cfg.user).trim()
      const defaults = smtpDefaultsFor(user)
      const port = Number(cfg.port)
      config = {
        ...stored,
        host: text(cfg.host).trim() || defaults.host,
        port: Number.isFinite(port) && port > 0 ? port : defaults.port,
        secure: typeof cfg.secure === 'boolean' ? cfg.secure : defaults.secure,
        user,
        password: text(cfg.password) || (passwordSet ? SECRET_MASK : ''),
        fromName: text(cfg.fromName).trim(),
        fromEmail: text(cfg.fromEmail).trim(),
      }
    } else if (type === 'POS') {
      const timeout = Number(cfg.timeoutSeconds)
      config = {
        enabled: true,
        methods: Object.fromEntries(POS_METHODS.map((m) => [m, true])),
        ...stored,
        provider: text(cfg.provider) === 'bancard' ? 'bancard' : 'simulator',
        environment: text(cfg.environment) === 'production' ? 'production' : 'sandbox',
        baseUrl: text(cfg.baseUrl).trim(),
        publicKey: text(cfg.publicKey).trim(),
        terminalId: text(cfg.terminalId).trim(),
        timeoutSeconds: Number.isFinite(timeout) && timeout > 0 ? timeout : 90,
        privateKey: text(cfg.privateKey) || (privateKeySet ? SECRET_MASK : ''),
      }
    } else {
      config = parsedJson
    }
    onSubmit({ id: connection?.id, type, name: name.trim(), description: description.trim(), isDefault, config })
  }

  const field = (id: string, label: string, node: React.ReactNode, error?: string) => (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
      {node}
      <FieldError message={error} />
    </div>
  )

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? 'Editar conexión' : 'Nueva conexión'}</DialogTitle>
          <DialogDescription>
            {editing
              ? 'Los secretos guardados no se muestran: déjalos vacíos para mantener los actuales.'
              : 'Los datos se guardan en la base de datos, no en archivos .env.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {field(
              'conn-name',
              'Nombre',
              <Input
                id="conn-name"
                className={cn('h-9', show('name') && invalidInput)}
                placeholder="Ej: Gmail facturas"
                value={name}
                disabled={saving}
                onChange={(e) => setName(e.target.value)}
              />,
              show('name'),
            )}
            {field(
              'conn-type',
              'Tipo',
              <Select value={type} onValueChange={(v) => setType(v as ConnectionTypeName)} disabled={editing || saving}>
                <SelectTrigger id="conn-type" className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CONNECTION_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {CONNECTION_TYPE_LABELS[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>,
            )}
          </div>

          {type === 'EMAIL' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {field(
                'conn-user',
                'Correo (usuario)',
                <Input
                  id="conn-user"
                  type="email"
                  className={cn('h-9', show('user') && invalidInput)}
                  placeholder="facturas@negocio.com.py"
                  value={text(cfg.user)}
                  disabled={saving}
                  onChange={(e) => set('user', e.target.value)}
                />,
                show('user'),
              )}
              {field(
                'conn-password',
                `Contraseña${passwordSet ? ' · guardada' : ''}`,
                <Input
                  id="conn-password"
                  type="password"
                  autoComplete="new-password"
                  className={cn('h-9', show('password') && invalidInput)}
                  placeholder={passwordSet ? 'Dejar vacío para mantener la actual' : 'Contraseña o clave de aplicación'}
                  value={text(cfg.password)}
                  disabled={saving}
                  onChange={(e) => set('password', e.target.value)}
                />,
                show('password'),
              )}
              {field(
                'conn-host',
                'Servidor SMTP (opcional)',
                <Input
                  id="conn-host"
                  className="h-9"
                  placeholder={smtpDefaultsFor(text(cfg.user)).host || 'smtp.gmail.com'}
                  value={text(cfg.host)}
                  disabled={saving}
                  onChange={(e) => set('host', e.target.value)}
                />,
              )}
              {field(
                'conn-port',
                'Puerto (opcional)',
                <Input
                  id="conn-port"
                  type="number"
                  className="h-9"
                  placeholder="587"
                  value={text(cfg.port)}
                  disabled={saving}
                  onChange={(e) => set('port', e.target.value)}
                />,
              )}
              {field(
                'conn-from',
                'Nombre del remitente (opcional)',
                <Input
                  id="conn-from"
                  className="h-9"
                  placeholder="Mi Negocio"
                  value={text(cfg.fromName)}
                  disabled={saving}
                  onChange={(e) => set('fromName', e.target.value)}
                />,
              )}
              <div className="flex items-center gap-2 sm:mt-5">
                <Switch
                  id="conn-secure"
                  checked={typeof cfg.secure === 'boolean' ? cfg.secure : smtpDefaultsFor(text(cfg.user)).secure}
                  onCheckedChange={(v) => set('secure', v)}
                  disabled={saving}
                />
                <Label htmlFor="conn-secure" className="text-sm">TLS directo (puerto 465)</Label>
              </div>
            </div>
          )}

          {type === 'POS' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {field(
                'conn-provider',
                'Proveedor',
                <Select
                  value={text(cfg.provider) === 'bancard' ? 'bancard' : 'simulator'}
                  onValueChange={(v) => set('provider', v)}
                  disabled={saving}
                >
                  <SelectTrigger id="conn-provider" className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(POS_PROVIDER_LABELS) as (keyof typeof POS_PROVIDER_LABELS)[]).map((p) => (
                      <SelectItem key={p} value={p}>{POS_PROVIDER_LABELS[p]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>,
              )}
              {field(
                'conn-env',
                'Ambiente',
                <Select
                  value={text(cfg.environment) === 'production' ? 'production' : 'sandbox'}
                  onValueChange={(v) => set('environment', v)}
                  disabled={saving}
                >
                  <SelectTrigger id="conn-env" className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="sandbox">Pruebas (sandbox)</SelectItem>
                    <SelectItem value="production">Producción</SelectItem>
                  </SelectContent>
                </Select>,
              )}
              {field('conn-baseurl', 'URL de la API', <Input id="conn-baseurl" className="h-9" value={text(cfg.baseUrl)} disabled={saving} onChange={(e) => set('baseUrl', e.target.value)} />)}
              {field('conn-terminal', 'Terminal / comercio', <Input id="conn-terminal" className="h-9" value={text(cfg.terminalId)} disabled={saving} onChange={(e) => set('terminalId', e.target.value)} />)}
              {field('conn-public', 'Clave pública', <Input id="conn-public" className="h-9" value={text(cfg.publicKey)} disabled={saving} onChange={(e) => set('publicKey', e.target.value)} />)}
              {field(
                'conn-private',
                `Clave privada${privateKeySet ? ' · guardada' : ''}`,
                <Input
                  id="conn-private"
                  type="password"
                  autoComplete="new-password"
                  className="h-9"
                  placeholder={privateKeySet ? 'Dejar vacío para mantener la actual' : ''}
                  value={text(cfg.privateKey)}
                  disabled={saving}
                  onChange={(e) => set('privateKey', e.target.value)}
                />,
              )}
              {field('conn-timeout', 'Espera máxima (segundos)', <Input id="conn-timeout" type="number" className="h-9" placeholder="90" value={text(cfg.timeoutSeconds)} disabled={saving} onChange={(e) => set('timeoutSeconds', e.target.value)} />)}
            </div>
          )}

          {usesJson &&
            field(
              'conn-json',
              'Configuración (JSON)',
              <Textarea
                id="conn-json"
                className={cn('min-h-[7.5rem] font-mono text-xs', show('json') && invalidInput)}
                placeholder='{ "host": "192.168.0.10", "port": 9100 }'
                value={json}
                disabled={saving}
                onChange={(e) => setJson(e.target.value)}
              />,
              show('json'),
            )}

          {field(
            'conn-desc',
            'Descripción (opcional)',
            <Input id="conn-desc" className="h-9" value={description} disabled={saving} onChange={(e) => setDescription(e.target.value)} />,
          )}

          <div className="flex items-center gap-2">
            <Switch id="conn-default" checked={isDefault} onCheckedChange={setIsDefault} disabled={saving} />
            <Label htmlFor="conn-default" className="text-sm">
              Conexión principal de {CONNECTION_TYPE_LABELS[type]}
            </Label>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button className="bg-orange-500 text-white hover:bg-orange-600" onClick={submit} disabled={saving}>
            {saving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Crear conexión'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
