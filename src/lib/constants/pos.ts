/** Name of the Settings row that stores the POS (card terminal / QR) configuration. */
export const POS_SETTING_NAME = 'pos_setting'

/** Payment methods that can be sent to the terminal (Prisma PaymentMethod enum values). */
export const POS_METHODS = ['CREDIT_CARD', 'DEBIT_CARD', 'QR_PAYMENT'] as const
export type PosMethod = (typeof POS_METHODS)[number]

export type PosProvider = 'simulator' | 'bancard'
export type PosEnvironment = 'sandbox' | 'production'

export interface PosConfig {
  /** Master switch: when false the cashier types vouchers by hand (current behaviour). */
  enabled: boolean
  provider: PosProvider
  environment: PosEnvironment
  /** Provider API base URL (Bancard: see docs/pendings.md) */
  baseUrl: string
  publicKey: string
  /** SECRET: never sent to the browser */
  privateKey: string
  /** Terminal / branch / shop identifier given by the provider */
  terminalId: string
  /** How long to wait for the customer to complete the payment */
  timeoutSeconds: number
  /** Which methods go to the terminal automatically */
  methods: Record<PosMethod, boolean>
}

export const DEFAULT_POS_CONFIG: PosConfig = {
  enabled: false,
  provider: 'simulator',
  environment: 'sandbox',
  baseUrl: '',
  publicKey: '',
  privateKey: '',
  terminalId: '',
  timeoutSeconds: 90,
  methods: { CREDIT_CARD: true, DEBIT_CARD: true, QR_PAYMENT: true },
}

/** Config the browser is allowed to see (no keys). */
export interface PosPublicConfig {
  enabled: boolean
  provider: PosProvider
  timeoutSeconds: number
  methods: Record<PosMethod, boolean>
}

export const POS_PROVIDER_LABELS: Record<PosProvider, string> = {
  simulator: 'Simulador (pruebas, sin terminal real)',
  bancard: 'Bancard (vPOS / Zimple)',
}

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Number(value)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback
}
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/** Merge stored/partial values with defaults and sanitize them. */
export function normalizePosConfig(values: unknown): PosConfig {
  const v = (values && typeof values === 'object' ? values : {}) as Record<string, any>
  const d = DEFAULT_POS_CONFIG
  const m = (v.methods && typeof v.methods === 'object' ? v.methods : {}) as Record<string, unknown>
  return {
    enabled: typeof v.enabled === 'boolean' ? v.enabled : d.enabled,
    provider: v.provider === 'bancard' || v.provider === 'simulator' ? v.provider : d.provider,
    environment: v.environment === 'production' ? 'production' : 'sandbox',
    baseUrl: str(v.baseUrl),
    publicKey: str(v.publicKey),
    privateKey: typeof v.privateKey === 'string' ? v.privateKey : '',
    terminalId: str(v.terminalId),
    timeoutSeconds: clamp(v.timeoutSeconds, 10, 600, d.timeoutSeconds),
    methods: {
      CREDIT_CARD: typeof m.CREDIT_CARD === 'boolean' ? m.CREDIT_CARD : d.methods.CREDIT_CARD,
      DEBIT_CARD: typeof m.DEBIT_CARD === 'boolean' ? m.DEBIT_CARD : d.methods.DEBIT_CARD,
      QR_PAYMENT: typeof m.QR_PAYMENT === 'boolean' ? m.QR_PAYMENT : d.methods.QR_PAYMENT,
    },
  }
}

export function toPublicPosConfig(config: PosConfig): PosPublicConfig {
  return {
    enabled: config.enabled,
    provider: config.provider,
    timeoutSeconds: config.timeoutSeconds,
    methods: config.methods,
  }
}

export interface PosChargeRequest {
  method: PosMethod
  amount: number
  invoiceNumber: string
  /** Identifies this attempt at the provider, so it can be looked up later */
  attemptKey: string
}

export interface PosChargeResult {
  /**
   * approved: paid | declined: customer/bank refused | error: certainly not charged
   * (not sent, not configured) | unknown: sent without an answer, it may have been charged
   */
  status: 'approved' | 'declined' | 'error' | 'unknown'
  /** Authorization / approval code to store as voucher */
  authorizationCode?: string
  /** Provider transaction id */
  reference?: string
  message?: string
}
