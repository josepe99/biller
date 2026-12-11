/**
 * Keeps credentials stored in the generic `Settings` JSON (mailbox password, POS private key…)
 * out of the browser: responses carry a mask, and when the masked value comes back on save the
 * stored secret is kept.
 */
export const SECRET_MASK = '••••••••'

const SECRET_KEY = /(password|passwd|secret|private.?key|api.?key|token)/i

type Json = unknown

export function maskSecrets<T extends Json>(value: T): T {
  if (Array.isArray(value)) return value.map(maskSecrets) as unknown as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, Json>).map(([k, v]) => [
        k,
        typeof v === 'string' && v.length > 0 && SECRET_KEY.test(k) ? SECRET_MASK : maskSecrets(v),
      ]),
    ) as T
  }
  return value
}

/** Replace masked values coming from the client with the ones already stored. */
export function restoreSecrets<T extends Json>(existing: Json, incoming: T): T {
  if (Array.isArray(incoming)) {
    return incoming.map((item, i) => restoreSecrets(Array.isArray(existing) ? existing[i] : undefined, item)) as unknown as T
  }
  if (incoming && typeof incoming === 'object') {
    const prev = (existing && typeof existing === 'object' ? existing : {}) as Record<string, Json>
    return Object.fromEntries(
      Object.entries(incoming as Record<string, Json>).map(([k, v]) => [
        k,
        v === SECRET_MASK ? prev[k] ?? '' : restoreSecrets(prev[k], v),
      ]),
    ) as T
  }
  return incoming
}

/** Mask the `values` of a Settings row (or list of rows). */
export function sanitizeSettingRow<R extends { values?: unknown } | null | undefined>(row: R): R {
  if (!row || typeof row !== 'object') return row
  return { ...row, values: maskSecrets((row as { values?: unknown }).values) } as R
}
