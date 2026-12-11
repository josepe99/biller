'use client'

import { useEffect, useState } from 'react'
import { CreditCard } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { FieldError, invalidInput } from '@/components/ui/field-error'
import { friendlyActionError } from '@/lib/utils/action-error'
import { cn } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import {
  getPosAdminConfigAction,
  testPosConnectionAction,
  updatePosConfigAction,
} from '@/lib/actions/pos'
import {
  DEFAULT_POS_CONFIG,
  POS_PROVIDER_LABELS,
  type PosConfig,
  type PosMethod,
  type PosProvider,
} from '@/lib/constants/pos'
import { getPaymentMethodLabel } from '@/lib/constants/payment-methods'

interface Props {
  canEdit: boolean
  /** Loaded by the server page (private key never included); when given nothing is fetched on mount */
  initial?: { config: PosConfig; privateKeySet: boolean }
}

const METHODS: PosMethod[] = ['CREDIT_CARD', 'DEBIT_CARD', 'QR_PAYMENT']

/** POS / card terminal configuration. The private key is write-only: it never comes back from the server. */
export function PosSettingsCard({ canEdit, initial }: Props) {
  const [config, setConfig] = useState<PosConfig>(initial?.config ?? DEFAULT_POS_CONFIG)
  const [privateKeySet, setPrivateKeySet] = useState(initial?.privateKeySet ?? false)
  const [loading, setLoading] = useState(!initial)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)

  useEffect(() => {
    if (initial) return
    getPosAdminConfigAction()
      .then((r) => {
        setConfig(r.config)
        setPrivateKeySet(r.privateKeySet)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const set = <K extends keyof PosConfig>(key: K, value: PosConfig[K]) =>
    setConfig((c) => ({ ...c, [key]: value }))

  const [submitted, setSubmitted] = useState(false)

  // Required only when the terminal is on and a real provider is selected
  const needsCredentials = config.enabled && config.provider !== 'simulator'
  const errors: Partial<Record<'baseUrl' | 'terminalId' | 'publicKey' | 'privateKey' | 'timeoutSeconds' | 'methods', string>> = {}
  if (needsCredentials) {
    if (!config.baseUrl.trim()) errors.baseUrl = 'La URL base es obligatoria.'
    else if (!/^https?:\/\//i.test(config.baseUrl.trim())) errors.baseUrl = 'Debe empezar con http:// o https://'
    if (!config.terminalId.trim()) errors.terminalId = 'El ID de terminal/comercio es obligatorio.'
    if (!config.publicKey.trim()) errors.publicKey = 'La clave pública es obligatoria.'
    if (!config.privateKey && !privateKeySet) errors.privateKey = 'La clave privada es obligatoria.'
  }
  if (config.enabled) {
    if (!(config.timeoutSeconds >= 10 && config.timeoutSeconds <= 600)) {
      errors.timeoutSeconds = 'Debe estar entre 10 y 600 segundos.'
    }
    if (!METHODS.some((m) => config.methods[m])) {
      errors.methods = 'Activa al menos un método para enviar al terminal.'
    }
  }
  const err = (key: keyof typeof errors) => (submitted && errors[key]) || ''

  const save = async () => {
    setSubmitted(true)
    if (Object.keys(errors).length > 0) {
      toast({
        variant: 'destructive',
        title: 'Faltan datos',
        description: 'Completa los campos obligatorios marcados en rojo para continuar.',
      })
      return
    }
    setSaving(true)
    try {
      const result = await updatePosConfigAction(config)
      if (result.success) {
        setConfig(result.config)
        setPrivateKeySet(result.privateKeySet)
        setSubmitted(false)
        toast({ title: 'Guardado', description: 'La configuración del POS fue actualizada.' })
      } else {
        toast({ variant: 'destructive', title: 'No se pudo guardar el POS', description: result.error })
      }
    } catch (error) {
      toast({ variant: 'destructive', title: 'No se pudo guardar el POS', description: friendlyActionError(error) })
    } finally {
      setSaving(false)
    }
  }

  const test = async () => {
    setTesting(true)
    try {
      const r = await testPosConnectionAction()
      toast({
        title: r.ok ? 'Conexión correcta' : 'Sin conexión con el terminal',
        description: r.message,
        variant: r.ok ? 'default' : 'destructive',
      })
    } catch (error) {
      toast({ variant: 'destructive', title: 'No se pudo probar la conexión', description: friendlyActionError(error) })
    } finally {
      setTesting(false)
    }
  }

  const disabled = !canEdit || loading || saving
  const fieldsDisabled = disabled || !config.enabled
  const isSimulator = config.provider === 'simulator'

  return (
    <section className="rounded-lg border p-3 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            <CreditCard className="h-4 w-4 text-orange-500" /> Terminal POS (tarjeta y QR)
          </h2>
          <p className="text-xs text-muted-foreground">
            Al elegir un método habilitado en "Confirmar pago", el monto se envía al terminal y el código de
            aprobación se guarda como comprobante.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="pos-enabled" className="text-sm">Activado</Label>
          <Switch
            id="pos-enabled"
            checked={config.enabled}
            disabled={disabled}
            onCheckedChange={(v) => set('enabled', v)}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1 lg:col-span-2">
          <Label htmlFor="pos-provider" className="text-xs text-muted-foreground">Proveedor</Label>
          <select
            id="pos-provider"
            className="h-9 w-full rounded-md border bg-background px-2 text-sm"
            value={config.provider}
            disabled={fieldsDisabled}
            onChange={(e) => set('provider', e.target.value as PosProvider)}
          >
            {(Object.keys(POS_PROVIDER_LABELS) as PosProvider[]).map((p) => (
              <option key={p} value={p}>{POS_PROVIDER_LABELS[p]}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="pos-env" className="text-xs text-muted-foreground">Ambiente</Label>
          <select
            id="pos-env"
            className="h-9 w-full rounded-md border bg-background px-2 text-sm"
            value={config.environment}
            disabled={fieldsDisabled || isSimulator}
            onChange={(e) => set('environment', e.target.value as PosConfig['environment'])}
          >
            <option value="sandbox">Pruebas (sandbox)</option>
            <option value="production">Producción</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="pos-timeout" className="text-xs text-muted-foreground">Espera máxima (segundos)</Label>
          <Input
            id="pos-timeout"
            type="number"
            min={10}
            max={600}
            className={cn('h-9', err('timeoutSeconds') && invalidInput)}
            aria-invalid={!!err('timeoutSeconds')}
            value={config.timeoutSeconds}
            disabled={fieldsDisabled}
            onChange={(e) => set('timeoutSeconds', Number(e.target.value))}
          />
          <FieldError message={err('timeoutSeconds')} />
        </div>

        {!isSimulator && (
          <>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="pos-url" className="text-xs text-muted-foreground">URL base de la API</Label>
              <Input
                id="pos-url"
                className={cn('h-9', err('baseUrl') && invalidInput)}
                aria-invalid={!!err('baseUrl')}
                placeholder="https://..."
                value={config.baseUrl}
                disabled={fieldsDisabled}
                onChange={(e) => set('baseUrl', e.target.value)}
              />
              <FieldError message={err('baseUrl')} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pos-terminal" className="text-xs text-muted-foreground">ID de terminal / comercio</Label>
              <Input
                id="pos-terminal"
                className={cn('h-9', err('terminalId') && invalidInput)}
                aria-invalid={!!err('terminalId')}
                value={config.terminalId}
                disabled={fieldsDisabled}
                onChange={(e) => set('terminalId', e.target.value)}
              />
              <FieldError message={err('terminalId')} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pos-public" className="text-xs text-muted-foreground">Clave pública</Label>
              <Input
                id="pos-public"
                className={cn('h-9', err('publicKey') && invalidInput)}
                aria-invalid={!!err('publicKey')}
                value={config.publicKey}
                disabled={fieldsDisabled}
                onChange={(e) => set('publicKey', e.target.value)}
              />
              <FieldError message={err('publicKey')} />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="pos-private" className="text-xs text-muted-foreground">
                Clave privada {privateKeySet && <span className="text-green-600 dark:text-green-400">· guardada</span>}
              </Label>
              <Input
                id="pos-private"
                type="password"
                autoComplete="new-password"
                className={cn('h-9', err('privateKey') && invalidInput)}
                aria-invalid={!!err('privateKey')}
                placeholder={privateKeySet ? 'Dejar vacío para mantener la actual' : 'Pegar clave privada'}
                value={config.privateKey}
                disabled={fieldsDisabled}
                onChange={(e) => set('privateKey', e.target.value)}
              />
              <FieldError message={err('privateKey')} />
            </div>
          </>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="text-xs text-muted-foreground">Enviar al terminal:</span>
          {METHODS.map((m) => (
            <label key={m} className="flex items-center gap-2 text-sm">
              <Switch
                checked={config.methods[m]}
                disabled={fieldsDisabled}
                onCheckedChange={(v) => set('methods', { ...config.methods, [m]: v })}
              />
              {getPaymentMethodLabel(m)}
            </label>
          ))}
        </div>
        <FieldError message={err('methods')} className="w-full" />
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="h-9" onClick={test} disabled={disabled || testing}>
            {testing ? 'Probando...' : 'Probar conexión'}
          </Button>
          {canEdit && (
            <Button size="sm" className="h-9 bg-orange-500 text-white hover:bg-orange-600" onClick={save} disabled={disabled}>
              {saving ? 'Guardando...' : 'Guardar'}
            </Button>
          )}
        </div>
      </div>
    </section>
  )
}
