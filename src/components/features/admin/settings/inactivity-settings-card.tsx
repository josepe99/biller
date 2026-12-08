'use client'

import { useEffect, useState } from 'react'
import { Timer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { toast } from '@/hooks/use-toast'
import { getInactivityConfigAction, updateInactivityConfigAction } from '@/lib/actions/inactivity'
import { DEFAULT_INACTIVITY_CONFIG, type InactivityConfig } from '@/lib/constants/inactivity'

interface Props {
  canEdit: boolean
}

/** Friendly editor for the `inactivity_setting` row. */
export function InactivitySettingsCard({ canEdit }: Props) {
  const [config, setConfig] = useState<InactivityConfig>(DEFAULT_INACTIVITY_CONFIG)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    getInactivityConfigAction()
      .then(setConfig)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const save = async () => {
    setSaving(true)
    try {
      const result = await updateInactivityConfigAction(config)
      if (result.success) {
        setConfig(result.config)
        toast({ title: 'Guardado', description: 'La configuración de inactividad fue actualizada.' })
      } else {
        toast({ title: 'Error', description: result.error, variant: 'destructive' })
      }
    } finally {
      setSaving(false)
    }
  }

  const disabled = !canEdit || loading || saving

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-orange-500">
          <Timer className="h-5 w-5" /> Cierre automático por inactividad
        </CardTitle>
        <CardDescription>
          Cierra la sesión del usuario (y su caja abierta) cuando no hay actividad. Se aplica a todos los usuarios
          y también funciona si el navegador se cierra.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="inactivity-enabled">Activar cierre por inactividad</Label>
          <Switch
            id="inactivity-enabled"
            checked={config.enabled}
            disabled={disabled}
            onCheckedChange={(enabled) => setConfig((c) => ({ ...c, enabled }))}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="inactivity-minutes">Tiempo de inactividad (minutos)</Label>
            <Input
              id="inactivity-minutes"
              type="number"
              min={1}
              max={1440}
              value={config.timeoutMinutes}
              disabled={disabled || !config.enabled}
              onChange={(e) => setConfig((c) => ({ ...c, timeoutMinutes: Number(e.target.value) }))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="inactivity-warning">Aviso previo (segundos)</Label>
            <Input
              id="inactivity-warning"
              type="number"
              min={0}
              max={300}
              value={config.warningSeconds}
              disabled={disabled || !config.enabled}
              onChange={(e) => setConfig((c) => ({ ...c, warningSeconds: Number(e.target.value) }))}
            />
          </div>
        </div>

        <div className="flex items-start justify-between gap-4">
          <div>
            <Label htmlFor="inactivity-close-register">Cerrar también la caja abierta</Label>
            <p className="text-sm text-muted-foreground">
              Se cierra sin arqueo: el monto contado se asume igual al esperado y queda anotado en las notas de cierre.
            </p>
          </div>
          <Switch
            id="inactivity-close-register"
            checked={config.autoCloseCashRegister}
            disabled={disabled || !config.enabled}
            onCheckedChange={(autoCloseCashRegister) => setConfig((c) => ({ ...c, autoCloseCashRegister }))}
          />
        </div>

        {canEdit && (
          <div className="flex justify-end">
            <Button onClick={save} disabled={disabled} className="bg-orange-500 hover:bg-orange-600 text-white">
              {saving ? 'Guardando...' : 'Guardar'}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
