'use client'

import { useEffect, useState } from 'react'
import { Timer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { FieldError, invalidInput } from '@/components/ui/field-error'
import { friendlyActionError } from '@/lib/utils/action-error'
import { cn } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { getInactivityConfigAction, updateInactivityConfigAction } from '@/lib/actions/inactivity'
import { DEFAULT_INACTIVITY_CONFIG, type InactivityConfig } from '@/lib/constants/inactivity'

interface Props {
  canEdit: boolean
  /** Loaded by the server page; when given nothing is fetched on mount */
  initial?: InactivityConfig
}

/** Friendly editor for the `inactivity_setting` row (flat section, no card chrome). */
export function InactivitySettingsCard({ canEdit, initial }: Props) {
  const [config, setConfig] = useState<InactivityConfig>(initial ?? DEFAULT_INACTIVITY_CONFIG)
  const [loading, setLoading] = useState(!initial)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (initial) return
    getInactivityConfigAction()
      .then(setConfig)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const [submitted, setSubmitted] = useState(false)

  const errors: { timeoutMinutes?: string; warningSeconds?: string } = {}
  if (config.enabled) {
    if (!Number.isInteger(config.timeoutMinutes) || config.timeoutMinutes < 1 || config.timeoutMinutes > 1440) {
      errors.timeoutMinutes = 'Ingresa un número entero entre 1 y 1440 minutos.'
    }
    if (!Number.isInteger(config.warningSeconds) || config.warningSeconds < 0 || config.warningSeconds > 300) {
      errors.warningSeconds = 'Ingresa un número entero entre 0 y 300 segundos.'
    }
  }
  const err = (key: keyof typeof errors) => (submitted && errors[key]) || ''

  const save = async () => {
    setSubmitted(true)
    if (Object.keys(errors).length > 0) {
      toast({
        variant: 'destructive',
        title: 'Faltan datos',
        description: 'Corrige los campos marcados en rojo para continuar.',
      })
      return
    }
    setSaving(true)
    try {
      const result = await updateInactivityConfigAction(config)
      if (result.success) {
        setConfig(result.config)
        setSubmitted(false)
        toast({ title: 'Guardado', description: 'La configuración de inactividad fue actualizada.' })
      } else {
        toast({ variant: 'destructive', title: 'No se pudo guardar', description: result.error })
      }
    } catch (error) {
      toast({ variant: 'destructive', title: 'No se pudo guardar', description: friendlyActionError(error) })
    } finally {
      setSaving(false)
    }
  }

  const disabled = !canEdit || loading || saving

  return (
    <section className="rounded-lg border p-3 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            <Timer className="h-4 w-4 text-orange-500" /> Cierre automático por inactividad
          </h2>
          <p className="text-xs text-muted-foreground">
            Cierra la sesión (y la caja abierta) de quien no tenga actividad. Aplica a todos los usuarios.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="inactivity-enabled" className="text-sm">Activado</Label>
          <Switch
            id="inactivity-enabled"
            checked={config.enabled}
            disabled={disabled}
            onCheckedChange={(enabled) => setConfig((c) => ({ ...c, enabled }))}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.5fr_auto]">
        <div className="space-y-1">
          <Label htmlFor="inactivity-minutes" className="text-xs text-muted-foreground">Inactividad (minutos)</Label>
          <Input
            id="inactivity-minutes"
            type="number"
            min={1}
            max={1440}
            className={cn('h-9', err('timeoutMinutes') && invalidInput)}
            aria-invalid={!!err('timeoutMinutes')}
            value={config.timeoutMinutes}
            disabled={disabled || !config.enabled}
            onChange={(e) => setConfig((c) => ({ ...c, timeoutMinutes: Number(e.target.value) }))}
          />
          <FieldError message={err('timeoutMinutes')} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="inactivity-warning" className="text-xs text-muted-foreground">Aviso previo (segundos)</Label>
          <Input
            id="inactivity-warning"
            type="number"
            min={0}
            max={300}
            className={cn('h-9', err('warningSeconds') && invalidInput)}
            aria-invalid={!!err('warningSeconds')}
            value={config.warningSeconds}
            disabled={disabled || !config.enabled}
            onChange={(e) => setConfig((c) => ({ ...c, warningSeconds: Number(e.target.value) }))}
          />
          <FieldError message={err('warningSeconds')} />
        </div>
        <div className="flex h-9 items-center gap-2 sm:mt-5">
          <Switch
            id="inactivity-close-register"
            checked={config.autoCloseCashRegister}
            disabled={disabled || !config.enabled}
            onCheckedChange={(autoCloseCashRegister) => setConfig((c) => ({ ...c, autoCloseCashRegister }))}
          />
          <Label htmlFor="inactivity-close-register" className="text-sm leading-tight">
            Cerrar también la caja abierta
            <span className="block text-xs font-normal text-muted-foreground">Sin arqueo; queda anotado en las notas.</span>
          </Label>
        </div>
        {canEdit && (
          <Button onClick={save} disabled={disabled} size="sm" className="h-9 bg-orange-500 text-white hover:bg-orange-600 sm:mt-5">
            {saving ? 'Guardando...' : 'Guardar'}
          </Button>
        )}
      </div>
    </section>
  )
}
