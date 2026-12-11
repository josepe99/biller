import type { PosChargeRequest, PosChargeResult, PosConfig } from '@/lib/constants/pos'

/** A payment provider/terminal. Add a new provider by implementing this and registering it in getPosAdapter. */
export interface PosAdapter {
  /** Verifies configuration/connectivity (used by the "Probar conexión" button). */
  test(): Promise<{ ok: boolean; message: string }>
  /** Sends the amount and waits for the customer to pay. Must never throw: return status 'error' instead. */
  charge(request: PosChargeRequest): Promise<PosChargeResult>
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Fake terminal for testing the whole flow without hardware.
 * Amounts ending in 13 are DECLINED, everything else is approved after ~1.5 s.
 */
class SimulatorAdapter implements PosAdapter {
  async test() {
    return { ok: true, message: 'Simulador activo: no se conecta a ningún terminal real.' }
  }
  async charge(request: PosChargeRequest): Promise<PosChargeResult> {
    await sleep(1500)
    if (Math.round(request.amount) % 100 === 13) {
      return { status: 'declined', message: 'Pago rechazado (simulador: montos terminados en 13).' }
    }
    const code = String(Math.floor(100000 + Math.random() * 900000))
    return {
      status: 'approved',
      authorizationCode: `SIM-${code}`,
      reference: `sim_${Date.now()}`,
      message: 'Aprobado (simulador).',
    }
  }
}

/**
 * Bancard connector: PLACEHOLDER. The real API contract (endpoints, signature, callbacks)
 * is not defined yet, see docs/pendings.md. It never fakes an approval.
 */
class BancardAdapter implements PosAdapter {
  constructor(private config: PosConfig) {}

  private missing(): string[] {
    const missing: string[] = []
    if (!this.config.baseUrl) missing.push('URL base')
    if (!this.config.publicKey) missing.push('clave pública')
    if (!this.config.privateKey) missing.push('clave privada')
    if (!this.config.terminalId) missing.push('ID de terminal/comercio')
    return missing
  }

  async test() {
    const missing = this.missing()
    if (missing.length > 0) {
      return { ok: false, message: `Faltan datos de Bancard: ${missing.join(', ')}.` }
    }
    return {
      ok: false,
      message:
        'Credenciales guardadas, pero la conexión real con Bancard todavía no está implementada (pendiente de documentación y credenciales). Ver docs/pendings.md.',
    }
  }

  async charge(): Promise<PosChargeResult> {
    const missing = this.missing()
    return {
      status: 'error',
      message:
        missing.length > 0
          ? `Bancard no está configurado (faltan: ${missing.join(', ')}).`
          : 'La integración con Bancard todavía no está implementada. Registra el pago manualmente.',
    }
  }
}

export function getPosAdapter(config: PosConfig): PosAdapter {
  return config.provider === 'bancard' ? new BancardAdapter(config) : new SimulatorAdapter()
}
