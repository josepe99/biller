import { useEffect, useState } from 'react'
import { usePosApi } from '@biller/pos-core/react'

// Checked once per page load and shared by every component that shows the "sent by email" notice
let cache: boolean | null = null

/**
 * true when the sender mailbox (email + password) exists in the database.
 * Only a boolean comes back from the server; the credentials never reach the browser.
 */
export function useInvoiceEmailConfigured(): boolean {
  const api = usePosApi()
  const [configured, setConfigured] = useState<boolean>(cache ?? false)

  useEffect(() => {
    if (cache !== null) return
    let active = true
    api.settings.invoiceEmailConfigured()
      .then((ok) => {
        cache = ok
        if (active) setConfigured(ok)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  return configured
}
