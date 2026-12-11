import { Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScanButton } from '@/components/ui/barcode-scanner'

interface BillingSearchBarProps {
  value: string
  onChange: (value: string) => void
  onSearch: () => void
  onScan: (code: string) => void
  disabled: boolean
}

/** Barcode / name search of the POS: text input, camera scanner and "Buscar". */
export function BillingSearchBar({ value, onChange, onSearch, onScan, disabled }: BillingSearchBarProps) {
  return (
    <div className="flex items-center gap-2 border-b px-3 py-2">
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Código de barras o nombre..."
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onSearch()}
          className="h-9 pl-8"
          disabled={disabled}
        />
      </div>
      <ScanButton onScan={onScan} disabled={disabled} className="h-9 w-9 p-0" />
      <Button onClick={onSearch} disabled={disabled} className="h-9 bg-orange-500 px-3 hover:bg-orange-600">
        Buscar
      </Button>
    </div>
  )
}
