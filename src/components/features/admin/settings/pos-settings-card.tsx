'use client'

import { useEffect, useState } from 'react'
import { CreditCard } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { FieldError } from '@/components/ui/field-error'
import { friendlyActionError } from '@/lib/utils/action-error'
import { toast } from '@/hooks/use-toast'
import {
  getPosAdminConfigAction,
  testPosConnectionAction,
  updatePosConfigAction,
} from '@/lib/actions/pos'
import { DEFAULT_POS_CONFIG, type PosConfig } from '@/lib/constants/pos'
import { SettingsSection } from './components/settings-section'
import { PosGeneralFields } from './components/pos-general-fields'
import { PosCredentialsFields } from './components/pos-credentials-fields'
import { PosMethodsToggles } from './components/pos-methods-toggles'
import { POS_TERMINAL_METHODS, type PosFieldErrors, type SetPosField } from './components/pos-form-types'

interface Props {
  canEdit: boolean
  /** Loaded by the server page (private key never included); when given nothing is fetched on mount */
  initial?: { config: PosConfig; privateKeySet: boolean }
}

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

  const set: SetPosField = (key, value) => setConfig((c) => ({ ...c, [key]: value }))

  const [submitted, setSubmitted] = useState(false)

  // Required only when the terminal is on and a real provider is selected
  const needsCredentials = config.enabled && config.provider !== 'simulator'
  const errors: PosFieldErrors = {}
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
    if (!POS_TERMINAL_METHODS.some((m) => config.methods[m])) {
      errors.methods = 'Activa al menos un método para enviar al terminal.'
    }
  }
  const shown: PosFieldErrors = submitted ? errors : {}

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
    <SettingsSection
      icon={CreditCard}
      title="Terminal POS (tarjeta y QR)"
      description={
        <>
          Al elegir un método habilitado en "Confirmar pago", el monto se envía al terminal y el código de
          aprobación se guarda como comprobante.
        </>
      }
      actions={
        <div className="flex items-center gap-2">
          <Label htmlFor="pos-enabled" className="text-sm">Activado</Label>
          <Switch
            id="pos-enabled"
            checked={config.enabled}
            disabled={disabled}
            onCheckedChange={(v) => set('enabled', v)}
          />
        </div>
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <PosGeneralFields config={config} set={set} errors={shown} disabled={fieldsDisabled} />
        {!isSimulator && (
          <PosCredentialsFields
            config={config}
            set={set}
            errors={shown}
            privateKeySet={privateKeySet}
            disabled={fieldsDisabled}
          />
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
        <PosMethodsToggles
          methods={config.methods}
          onChange={(methods) => set('methods', methods)}
          disabled={fieldsDisabled}
        />
        <FieldError message={shown.methods} className="w-full" />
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
    </SettingsSection>
  )
}
