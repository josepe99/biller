/**
 * Which company the current work belongs to, when it does not come from the session cookie:
 * background jobs, sync requests of a local server, scripts and tests.
 */
import { AsyncLocalStorage } from 'node:async_hooks'

interface TenantState {
  storage: AsyncLocalStorage<{ companyId: string }>
  fallback: string | null
}

// On globalThis: Next.js may load this module more than once (instrumentation, app, HMR)
const globalForTenant = globalThis as unknown as { __tenant?: TenantState }
const state = (globalForTenant.__tenant ??= { storage: new AsyncLocalStorage(), fallback: null })

/** Runs `work` scoped to one company. */
export function runAsCompany<T>(companyId: string, work: () => Promise<T>): Promise<T> {
  // `await` inside the context: Prisma queries only start when awaited
  return state.storage.run({ companyId }, async () => await work())
}

export const explicitCompanyId = (): string | null => state.storage.getStore()?.companyId ?? null

/** ONLY for scripts and tests that work on a single company. Never call it from the app. */
export function setFallbackCompany(companyId: string | null): void {
  state.fallback = companyId
}

export const fallbackCompanyId = (): string | null => state.fallback
