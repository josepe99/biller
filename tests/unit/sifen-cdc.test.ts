import { describe, expect, it } from 'vitest'
import { buildCdc, checkDigit, generateSecurityCode, type CdcInput } from '@/lib/sifen/cdc'

// Manual Técnico 150, §10.1 and §13.8.4.
const MANUAL_CDC = '01444444017001001001452822017012515873260988'

const input: CdcInput = {
  documentType: 1,
  ruc: '44444401',
  rucCheckDigit: 7,
  establishment: '001',
  expeditionPoint: '001',
  number: 14528,
  taxpayerType: 2,
  issueDate: '2017-01-25T09:35:17',
  emissionType: 1,
  securityCode: '587326098',
}

describe('checkDigit (module 11, base 11)', () => {
  it('reproduces the check digits of the manual example', () => {
    expect(checkDigit(MANUAL_CDC.slice(0, 43))).toBe(8)
    expect(checkDigit('44444401')).toBe(7)
  })

  it('reads the letter of an alphanumeric RUC as its ASCII code', () => {
    expect(checkDigit('123A')).toBe(checkDigit('12365'))
  })
})

describe('buildCdc', () => {
  it('builds the CDC of the manual example', () => {
    expect(buildCdc(input)).toBe(MANUAL_CDC)
  })

  it('pads a short RUC with zeros', () => {
    expect(buildCdc({ ...input, ruc: '80001', rucCheckDigit: 0 }).slice(2, 10)).toBe('00080001')
  })

  it.each([
    ['establishment', { establishment: '1' }],
    ['expedition point', { expeditionPoint: '0001' }],
    ['number', { number: 10_000_000 }],
    ['number', { number: 0 }],
    ['RUC', { ruc: '123456789' }],
    ['security code', { securityCode: '123' }],
    ['issue date', { issueDate: '25/01/2017' }],
  ])('rejects an invalid %s', (_name, over) => {
    expect(() => buildCdc({ ...input, ...over })).toThrow()
  })
})

describe('generateSecurityCode', () => {
  it('returns nine digits, never zero and never the document number (§10.3)', () => {
    const draws = [0, 14528, 42]
    const code = generateSecurityCode(14528, () => draws.shift() as number)
    expect(code).toBe('000000042')
  })

  it('is random by default', () => {
    const codes = new Set(Array.from({ length: 20 }, () => generateSecurityCode(1)))
    expect(codes.size).toBeGreaterThan(1)
    for (const code of codes) expect(code).toMatch(/^\d{9}$/)
  })
})
