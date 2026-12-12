import type { ComponentProps } from 'react'
import { Input } from '@/components/ui/input'
import { invalidInput } from '@/components/ui/field-error'
import { cn } from '@/lib/utils'
import { SettingsField } from './settings-field'

interface Props extends Omit<ComponentProps<typeof Input>, 'id' | 'value' | 'onChange'> {
  /** Business value key; the input id is `biz-<name>` */
  name: string
  label: string
  value: string
  required?: boolean
  error?: string
  onChange: (value: string) => void
}

/** Text input of the business data form, with required mark and error message. */
export function BusinessTextField({ name, label, value, required, error, onChange, ...inputProps }: Props) {
  const id = `biz-${name}`
  return (
    <SettingsField id={id} label={label} required={required} error={error}>
      <Input
        id={id}
        className={cn('h-9', error && invalidInput)}
        aria-invalid={!!error}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        {...inputProps}
      />
    </SettingsField>
  )
}
