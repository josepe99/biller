'use client'

import { cn } from '@/lib/utils'
import { useUrlParams } from '../use-url-params'

export interface AdminFilterOption {
  value: string
  label: string
  /** Shown next to the label when given */
  count?: number
}

interface Props {
  /** URL param this filter writes, e.g. `status` */
  param: string
  options: AdminFilterOption[]
  /** Current value (from the URL); the first option is the default and is not written to the URL */
  value: string
  ariaLabel: string
}

/** Tab-like filter stored in the URL (`?<param>=`). Each module passes its own options. */
export function AdminFilterTabs({ param, options, value, ariaLabel }: Props) {
  const { setParams, pending } = useUrlParams()
  const defaultValue = options[0]?.value
  return (
    <div className="flex flex-wrap items-center gap-1 text-sm" role="tablist" aria-label={ariaLabel}>
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={selected}
            disabled={pending}
            onClick={() => setParams({ [param]: option.value === defaultValue ? null : option.value })}
            className={cn(
              'rounded-md px-3 py-1.5 transition-colors',
              selected
                ? 'bg-orange-100 font-medium text-orange-700 dark:bg-orange-500/20 dark:text-orange-300'
                : 'text-muted-foreground hover:bg-muted',
            )}
          >
            {option.label}
            {option.count !== undefined && <span className="ml-1 text-xs opacity-70">{option.count}</span>}
          </button>
        )
      })}
    </div>
  )
}
