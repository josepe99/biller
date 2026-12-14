'use client'

import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { useTheme } from 'next-themes'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

/** Light / dark mode. Saved in this browser (next-themes), so it applies only on this device. */
export function AppearanceSettingsCard() {
  const { resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)

  useEffect(() => setMounted(true), [])

  // Until mounted the theme is unknown on the server; render "light" so the HTML always matches
  const isDark = mounted && resolvedTheme === 'dark'

  return (
    <section className="rounded-lg border p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            {isDark ? <Moon className="h-4 w-4 text-orange-500" /> : <Sun className="h-4 w-4 text-orange-500" />}
            Apariencia
          </h2>
          <p className="text-xs text-muted-foreground">
            Modo claro u oscuro. Se guarda en este navegador, no cambia el de otros usuarios.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="dark-mode" className="text-sm">Modo oscuro</Label>
          <Switch
            id="dark-mode"
            checked={isDark}
            disabled={!mounted}
            onCheckedChange={(checked) => setTheme(checked ? 'dark' : 'light')}
          />
        </div>
      </div>
    </section>
  )
}
