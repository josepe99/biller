import { randomInt } from 'node:crypto'

/**
 * Control code (CDC) of an electronic document.
 * DNIT, Manual Técnico SIFEN v150, §10.1 to §10.3.
 */
export interface CdcInput {
  /** iTiDE: 1 invoice, 4 self-invoice, 5 credit note, 6 debit note, 7 remission. */
  documentType: number
  /** Issuer RUC without check digit. */
  ruc: string
  rucCheckDigit: number
  establishment: string
  expeditionPoint: string
  number: number
  /** iTipCont: 1 individual, 2 legal entity. */
  taxpayerType: 1 | 2
  /** dFeEmiDE, local time: YYYY-MM-DDTHH:mm:ss. */
  issueDate: string
  /** iTipEmi: 1 normal, 2 contingency. */
  emissionType: 1 | 2
  securityCode: string
}

/** Module 11 with weights 2 to 11. Letters count as their ASCII code. */
export function checkDigit(value: string): number {
  const digits = Array.from(value, (char) =>
    /\d/.test(char) ? char : String(char.toUpperCase().charCodeAt(0))
  ).join('')

  let weight = 2
  let total = 0
  for (let index = digits.length - 1; index >= 0; index--) {
    total += Number(digits[index]) * weight
    weight = weight === 11 ? 2 : weight + 1
  }
  const remainder = total % 11
  return remainder > 1 ? 11 - remainder : 0
}

function expect(value: string, pattern: RegExp, field: string): string {
  if (!pattern.test(value)) throw new Error(`Invalid ${field}: "${value}"`)
  return value
}

export function buildCdc(input: CdcInput): string {
  if (!Number.isInteger(input.number) || input.number < 1 || input.number > 9_999_999) {
    throw new Error(`Invalid number: ${input.number}`)
  }
  const date = expect(input.issueDate, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/, 'issue date')

  const body = [
    String(input.documentType).padStart(2, '0'),
    expect(input.ruc, /^[1-9]\d{1,6}[0-9A-D]$/, 'RUC').padStart(8, '0'),
    String(input.rucCheckDigit),
    expect(input.establishment, /^\d{3}$/, 'establishment'),
    expect(input.expeditionPoint, /^\d{3}$/, 'expedition point'),
    String(input.number).padStart(7, '0'),
    String(input.taxpayerType),
    date.slice(0, 10).replaceAll('-', ''),
    String(input.emissionType),
    expect(input.securityCode, /^\d{9}$/, 'security code'),
  ].join('')

  return body + checkDigit(body)
}

/** dCodSeg: random, non-zero, nine digits and different from the document number (§10.3). */
export function generateSecurityCode(
  documentNumber: number,
  random: () => number = () => randomInt(1, 1_000_000_000)
): string {
  let code = random()
  while (code === 0 || code === documentNumber) code = random()
  return String(code).padStart(9, '0')
}
