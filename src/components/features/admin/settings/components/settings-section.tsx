import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

interface Props {
  icon: LucideIcon
  title: string
  description?: ReactNode
  /** Rendered on the right of the title (buttons, switches) */
  actions?: ReactNode
  children: ReactNode
}

/** Bordered block of the settings page: icon + title, optional description and actions. */
export function SettingsSection({ icon: Icon, title, description, actions, children }: Props) {
  return (
    <section className="rounded-lg border p-3 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            <Icon className="h-4 w-4 text-orange-500" /> {title}
          </h2>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  )
}
