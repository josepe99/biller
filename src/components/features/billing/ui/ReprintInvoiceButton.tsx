import { Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Takes the place of "Cobrar" when an already processed invoice is shown.
 * Printing is not available yet: the button is a placeholder with no action.
 */
export function ReprintInvoiceButton() {
  return (
    <Button type="button" className="h-16 w-full bg-orange-500 text-2xl font-bold hover:bg-orange-600">
      <Printer className="mr-2 h-8 w-8" />
      Reimprimir
    </Button>
  )
}
