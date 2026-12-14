import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'

/** sha256 hex. Only hashes of API keys and pairing codes are ever stored. */
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

/** Constant-time comparison of two hex digests. */
export function safeEqualHex(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex')
  const y = Buffer.from(b, 'hex')
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y)
}

/** API key an edge uses on every request. Shown once, when the edge pairs. */
export const generateApiKey = () => `bk_live_${randomBytes(24).toString('hex')}`

// No 0/O/1/I/L: the code is typed by a person on the store PC
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

/** One-time pairing code, format AAAA-BBBB. */
export function generatePairingCode(): string {
  const part = () => Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')
  return `${part()}-${part()}`
}

export const normalizePairingCode = (code: string) => code.trim().toUpperCase()
