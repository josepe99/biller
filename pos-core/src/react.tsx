'use client'

import { createContext, useContext, type ReactNode } from 'react'
import type { PosApi } from './pos-api'

/** React binding of the PosApi port. Separate entry point (`@biller/pos-core/react`) so the core stays React-free. */
const PosApiContext = createContext<PosApi | null>(null)

export function PosApiProvider({ api, children }: { api: PosApi; children: ReactNode }) {
  return <PosApiContext.Provider value={api}>{children}</PosApiContext.Provider>
}

export function usePosApi(): PosApi {
  const api = useContext(PosApiContext)
  if (!api) throw new Error('usePosApi() needs a <PosApiProvider> above it')
  return api
}
