'use client'

import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface PageHeaderProps {
  title: string
  subtitle?: string
  /** Show a back arrow that navigates to this path */
  backHref?: string
  /** …or a back arrow that runs this handler */
  onBack?: () => void
  /** Right-aligned actions (buttons) */
  actions?: React.ReactNode
}

/**
 * Flat page header used by the admin/stock pages instead of a Card header:
 * back arrow + title on one line at the very top, actions on the right.
 */
export function PageHeader({ title, subtitle, backHref, onBack, actions }: PageHeaderProps) {
  const back = backHref ? (
    <Button asChild variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label="Volver">
      <Link href={backHref}>
        <ArrowLeft className="h-5 w-5" />
      </Link>
    </Button>
  ) : onBack ? (
    <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={onBack} aria-label="Volver">
      <ArrowLeft className="h-5 w-5" />
    </Button>
  ) : null

  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-1">
        {back}
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold text-orange-500 sm:text-xl">{title}</h1>
          {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
