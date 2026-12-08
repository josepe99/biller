/** Name of the row in the `Settings` collection that stores the inactivity configuration. */
export const INACTIVITY_SETTING_NAME = 'inactivity_setting'

export interface InactivityConfig {
  /** Master switch. When false nobody is logged out or auto-closed for being idle. */
  enabled: boolean
  /** Idle minutes before the user is logged out (and the register auto-closed). */
  timeoutMinutes: number
  /** Also close the user's open cash register when the inactivity timeout is reached. */
  autoCloseCashRegister: boolean
  /** Seconds of warning shown before the logout happens. */
  warningSeconds: number
}

export const DEFAULT_INACTIVITY_CONFIG: InactivityConfig = {
  enabled: true,
  timeoutMinutes: 30,
  autoCloseCashRegister: true,
  warningSeconds: 60,
}

export const AUTO_CLOSE_NOTE =
  'Cierre automático por inactividad (sin arqueo: el monto contado se asumió igual al esperado)'

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Number(value)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback
}

/** Merge stored/partial values with defaults and clamp them to sane ranges. */
export function normalizeInactivityConfig(values: unknown): InactivityConfig {
  const v = (values && typeof values === 'object' ? values : {}) as Partial<InactivityConfig>
  const d = DEFAULT_INACTIVITY_CONFIG
  return {
    enabled: typeof v.enabled === 'boolean' ? v.enabled : d.enabled,
    timeoutMinutes: clamp(v.timeoutMinutes, 1, 24 * 60, d.timeoutMinutes),
    autoCloseCashRegister:
      typeof v.autoCloseCashRegister === 'boolean' ? v.autoCloseCashRegister : d.autoCloseCashRegister,
    warningSeconds: clamp(v.warningSeconds, 0, 300, d.warningSeconds),
  }
}
