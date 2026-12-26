import type { Metadata, Viewport } from 'next'
import { TillApp } from '@/components/features/till/till-app'

export const metadata: Metadata = {
  title: 'Biller Caja',
  manifest: '/caja.webmanifest',
  appleWebApp: { capable: true, title: 'Biller Caja' },
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#f97316' }

/**
 * Till that works without internet. The page itself is static and has no data, so the device can keep
 * it; everything it shows comes from the device (docs/pwa-offline.md).
 */
export default function TillPage() {
  return <TillApp />
}
