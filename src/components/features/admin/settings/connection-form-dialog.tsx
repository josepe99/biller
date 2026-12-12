'use client'

import { useEffect, useState } from 'react'
import type { Connection } from '@prisma/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { invalidInput } from '@/components/ui/field-error'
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
  type ConnectionTypeName,
} from '@/lib/constants/connections'
import { SECRET_MASK } from '@/lib/utils/secrets'
import { cn } from '@/lib/utils'
import {
  asObject,
  buildConnectionConfig,
  isEmail,
  parseConfigJson,
  text,
  type ConnectionConfig,
} from './connection-config'
import { SettingsField } from './components/settings-field'
import { ConnectionEmailFields } from './components/connection-email-fields'
import { ConnectionPosFields } from './components/connection-pos-fields'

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

/** Create / edit a connection. Fields depend on the type; PRINTER and OTHER take free JSON. */
export function ConnectionFormDialog({ open, onOpenChange, connection, saving, onSubmit }: Props) {
  const editing = !!connection
  const [type, setType] = useState<ConnectionTypeName>('EMAIL')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [isDefault, setIsDefault] = useState(false)
  const [cfg, setCfg] = useState<ConnectionConfig>({})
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
  const { value: parsedJson, error: jsonError } = usesJson ? parseConfigJson(json) : { value: {}, error: '' }

  const user = text(cfg.user).trim()
  const errors = {
    name: name.trim() ? '' : 'El nombre es obligatorio.',
    user: type !== 'EMAIL' ? '' : !user ? 'El correo es obligatorio.' : !isEmail(user) ? 'El correo no es válido.' : '',
    password: type === 'EMAIL' && !text(cfg.password) && !passwordSet ? 'La contraseña es obligatoria.' : '',
    json: jsonError,
  }
  const hasErrors = Object.values(errors).some(Boolean)
  const show = (key: keyof typeof errors) => (submitted && errors[key]) || ''

  const submit = () => {
    setSubmitted(true)
    if (hasErrors) return
    onSubmit({
      id: connection?.id,
      type,
      name: name.trim(),
      description: description.trim(),
      isDefault,
      config: buildConnectionConfig(type, cfg, stored, parsedJson),
    })
  }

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
            <SettingsField id="conn-name" label="Nombre" error={show('name')}>
              <Input
                id="conn-name"
                className={cn('h-9', show('name') && invalidInput)}
                placeholder="Ej: Gmail facturas"
                value={name}
                disabled={saving}
                onChange={(e) => setName(e.target.value)}
              />
            </SettingsField>
            <SettingsField id="conn-type" label="Tipo">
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
              </Select>
            </SettingsField>
          </div>

          {type === 'EMAIL' && (
            <ConnectionEmailFields
              cfg={cfg}
              onChange={set}
              errors={{ user: show('user'), password: show('password') }}
              passwordSet={passwordSet}
              disabled={saving}
            />
          )}

          {type === 'POS' && (
            <ConnectionPosFields cfg={cfg} onChange={set} privateKeySet={privateKeySet} disabled={saving} />
          )}

          {usesJson && (
            <SettingsField id="conn-json" label="Configuración (JSON)" error={show('json')}>
              <Textarea
                id="conn-json"
                className={cn('min-h-[7.5rem] font-mono text-xs', show('json') && invalidInput)}
                placeholder='{ "host": "192.168.0.10", "port": 9100 }'
                value={json}
                disabled={saving}
                onChange={(e) => setJson(e.target.value)}
              />
            </SettingsField>
          )}

          <SettingsField id="conn-desc" label="Descripción (opcional)">
            <Input id="conn-desc" className="h-9" value={description} disabled={saving} onChange={(e) => setDescription(e.target.value)} />
          </SettingsField>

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
