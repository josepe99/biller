import type { ReactNode } from 'react'
import { Label } from '@/components/ui/label'
import { FieldError } from '@/components/ui/field-error'
import { cn } from '@/lib/utils'

interface Props {
  id: string
  label: ReactNode
  required?: boolean
  error?: string
  className?: string
  children: ReactNode
}

/** Label + control + error message: the layout every settings form field shares. */
export function SettingsField({ id, label, required, error, className, children }: Props) {
  return (
    <div className={cn('space-y-1', className)}>
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </Label>
      {children}
      <FieldError message={error} />
    </div>
  )
}
