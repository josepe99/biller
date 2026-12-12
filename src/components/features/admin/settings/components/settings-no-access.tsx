import { Settings as SettingsIcon } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'

/** Shown instead of the settings page when the user lacks `settings:read`. */
export function SettingsNoAccess({ onBack }: { onBack: () => void }) {
  return (
    <div>
      <PageHeader title="Configuraciones del Sistema" onBack={onBack} />
      <div className="py-12 text-center">
        <SettingsIcon className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
        <h3 className="mb-1 text-lg font-semibold text-muted-foreground">Sin permisos de acceso</h3>
        <p className="text-sm text-muted-foreground">
          No tienes permisos para ver las configuraciones del sistema.
        </p>
      </div>
    </div>
  )
}
