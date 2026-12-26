import { createHash } from 'node:crypto'

/**
 * Content of the KuDE QR code (field dCarQR).
 * DNIT, Manual Técnico SIFEN v150, §13.8.
 */
export type SifenEnvironment = 'test' | 'production'

export interface QrInput {
  environment: SifenEnvironment
  cdc: string
  /** dFeEmiDE, exactly as written in the XML. */
  issueDate: string
  /** A RUC (dRucRec) or another identity document (dNumIDRec). */
  receiver: { isTaxpayer: boolean; id: string }
  total: number
  vatTotal: number
  itemCount: number
  /** DigestValue of the XML signature, in base64. */
  digestValue: string
  cscId: string
  /** Taxpayer secret code. Only feeds the hash. */
  csc: string
}

const PORTAL: Record<SifenEnvironment, string> = {
  production: 'https://ekuatia.set.gov.py/consultas/qr?',
  test: 'https://ekuatia.set.gov.py/consultas-test/qr?',
}

const hex = (value: string) => Buffer.from(value, 'utf8').toString('hex')

export function buildQrUrl(input: QrInput): string {
  const params = [
    ['nVersion', '150'],
    ['Id', input.cdc],
    ['dFeEmiDE', hex(input.issueDate)],
    [input.receiver.isTaxpayer ? 'dRucRec' : 'dNumIDRec', input.receiver.id],
    ['dTotGralOpe', input.total],
    ['dTotIVA', input.vatTotal],
    ['cItems', input.itemCount],
    ['DigestValue', hex(input.digestValue)],
    ['IdCSC', input.cscId],
  ]
    .map(([name, value]) => `${name}=${value}`)
    .join('&')

  const hash = createHash('sha256').update(params + input.csc).digest('hex')
  return `${PORTAL[input.environment]}${params}&cHashQR=${hash}`
}
