'use client'

import type { ReactNode } from 'react'
import { PosApiProvider } from '@biller/pos-core/react'
import { serverActionsPosApi } from '@/lib/pos/server-actions-pos-api'

/** Gives the POS components the cloud implementation of `PosApi` (Server Actions). */
export function CloudPosApiProvider({ children }: { children: ReactNode }) {
  return <PosApiProvider api={serverActionsPosApi}>{children}</PosApiProvider>
}
