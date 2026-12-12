import { Label } from '@/components/ui/label'
import { JsonCodeEditor } from '../json-code-editor'

interface Props {
  value: string
  onChange: (value: string) => void
  error: string
  disabled: boolean
}

/** "Valores (JSON)" editor of a generic setting, with the parse error next to the label. */
export function SettingsJsonValuesField({ value, onChange, error, disabled }: Props) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-2 flex items-center justify-between">
        <Label>Valores (JSON)</Label>
        {error && <span className="text-sm text-destructive">{error}</span>}
      </div>
      <div className="min-h-0 flex-1">
        <JsonCodeEditor value={value} onChange={onChange} disabled={disabled} error={error} />
      </div>
    </div>
  )
}
