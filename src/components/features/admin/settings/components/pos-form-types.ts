import type { PosConfig, PosMethod } from '@/lib/constants/pos'

export type PosErrorKey = 'baseUrl' | 'terminalId' | 'publicKey' | 'privateKey' | 'timeoutSeconds' | 'methods'
/** Errors to show (already filtered: empty until the user tries to save). */
export type PosFieldErrors = Partial<Record<PosErrorKey, string>>
export type SetPosField = <K extends keyof PosConfig>(key: K, value: PosConfig[K]) => void

/** Payment methods that can be sent to the terminal. */
export const POS_TERMINAL_METHODS: PosMethod[] = ['CREDIT_CARD', 'DEBIT_CARD', 'QR_PAYMENT']
