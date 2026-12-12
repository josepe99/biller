import { smtpDefaultsFor, type ConnectionTypeName } from '@/lib/constants/connections'
import { POS_METHODS } from '@/lib/constants/pos'
import { SECRET_MASK } from '@/lib/utils/secrets'

export type ConnectionConfig = Record<string, unknown>

export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
export const asObject = (value: unknown): ConnectionConfig =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as ConnectionConfig) : {}
export const text = (value: unknown) => (typeof value === 'string' ? value : value == null ? '' : String(value))

/** Parses the free JSON config of PRINTER / OTHER connections. */
export function parseConfigJson(json: string): { value: ConnectionConfig; error: string } {
  try {
    const parsed = JSON.parse(json || '{}')
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return { value: parsed, error: '' }
    return { value: {}, error: 'Debe ser un objeto JSON, por ejemplo { "host": "192.168.0.10" }.' }
  } catch {
    return { value: {}, error: 'JSON no válido.' }
  }
}

/**
 * Turns the form state into the config saved for the connection type. Empty secrets keep the
 * stored ones (sent back as the mask); PRINTER / OTHER save the parsed JSON as is.
 */
export function buildConnectionConfig(
  type: ConnectionTypeName,
  cfg: ConnectionConfig,
  stored: ConnectionConfig,
  parsedJson: ConnectionConfig,
): ConnectionConfig {
  if (type === 'EMAIL') {
    const user = text(cfg.user).trim()
    const defaults = smtpDefaultsFor(user)
    const port = Number(cfg.port)
    return {
      ...stored,
      host: text(cfg.host).trim() || defaults.host,
      port: Number.isFinite(port) && port > 0 ? port : defaults.port,
      secure: typeof cfg.secure === 'boolean' ? cfg.secure : defaults.secure,
      user,
      password: text(cfg.password) || (stored.password === SECRET_MASK ? SECRET_MASK : ''),
      fromName: text(cfg.fromName).trim(),
      fromEmail: text(cfg.fromEmail).trim(),
    }
  }
  if (type === 'POS') {
    const timeout = Number(cfg.timeoutSeconds)
    const methods = asObject(cfg.methods)
    return {
      ...stored,
      // Unset means on, so a new POS connection sends every method to the terminal
      enabled: cfg.enabled !== false,
      methods: Object.fromEntries(POS_METHODS.map((m) => [m, methods[m] !== false])),
      provider: text(cfg.provider) === 'bancard' ? 'bancard' : 'simulator',
      environment: text(cfg.environment) === 'production' ? 'production' : 'sandbox',
      baseUrl: text(cfg.baseUrl).trim(),
      publicKey: text(cfg.publicKey).trim(),
      terminalId: text(cfg.terminalId).trim(),
      timeoutSeconds: Number.isFinite(timeout) && timeout > 0 ? timeout : 90,
      privateKey: text(cfg.privateKey) || (stored.privateKey === SECRET_MASK ? SECRET_MASK : ''),
    }
  }
  return parsedJson
}
