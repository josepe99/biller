import * as React from 'react'
import { cn } from '@/lib/utils'

/** Red message under a field (render only when there is an error). */
export function FieldError({ message, className }: { message?: string | null; className?: string }) {
  if (!message) return null
  return (
    <p role="alert" className={cn('text-xs font-medium text-red-600 dark:text-red-400', className)}>
      {message}
    </p>
  )
}

/** Extra classes for an input in error state (red border + ring). */
export const invalidInput = 'border-red-500 focus-visible:ring-red-500 dark:border-red-500'
