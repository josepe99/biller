'use server'

import { requireAccess } from '@/lib/utils/guard'

export interface RucLookupResult {
  /** RUC with check digit, e.g. "5534585-9" */
  ruc: string
  name: string
  lastname: string
  /** "name lastname" (or the company name when there is no comma) */
  fullName: string
  /** e.g. "ACTIVO" */
  status: string
}

const RUC_ENDPOINT = 'https://rucparaguay.info/consulta.php'

const toTitleCase = (s: string) =>
  s.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_m, space: string, ch: string) => space + ch.toUpperCase())

/**
 * Looks a RUC up in the public registry and splits `razon_social` ("LAST, FIRST") into
 * lastname / name. Runs on the server (no CORS, and the browser never talks to the third party).
 * Returns null when not found or when the service is unavailable.
 */
export async function lookupRucAction(input: string): Promise<RucLookupResult | null> {
  await requireAccess()
  // Accept "5534585" or "5534585-9": the service expects the RUC without check digit.
  const term = input.trim().split('-')[0].replace(/\D/g, '')
  if (term.length < 5 || term.length > 10) return null

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 6000)
  try {
    const res = await fetch(`${RUC_ENDPOINT}?term=${encodeURIComponent(term)}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    })
    if (!res.ok) return null

    const data: unknown = await res.json()
    if (!Array.isArray(data) || data.length === 0) return null

    const item =
      (data as any[]).find((d) => String(d?.ruc_final ?? '').startsWith(`${term}-`)) ?? (data as any[])[0]
    const ruc = String(item?.ruc_final ?? '').trim()
    const companyName = String(item?.razon_social ?? '').trim()
    if (!ruc || !companyName) return null

    const parts = companyName.split(',').map((p) => p.trim())
    const lastname = parts[0] ?? ''
    const name = parts[1] ?? ''
    // People come as "LASTNAME, NAME" -> "Name Lastname". Companies (no comma) stay as-is.
    const fullName = name ? toTitleCase(`${name} ${lastname}`) : companyName

    return {
      ruc,
      name: name ? toTitleCase(name) : '',
      lastname: name ? toTitleCase(lastname) : lastname,
      fullName,
      status: String(item?.estado ?? '').trim(),
    }
  } catch (error) {
    console.error('RUC lookup failed:', error instanceof Error ? error.message : error)
    return null
  } finally {
    clearTimeout(timer)
  }
}
