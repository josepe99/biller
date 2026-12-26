import { describe, expect, it } from 'vitest'
import { buildQrUrl, type QrInput } from '@/lib/sifen/qr'

// Manual Técnico 150, §13.8.4: worked example with its expected hash.
const input: QrInput = {
  environment: 'production',
  cdc: '01444444017001001001452822017012515873260988',
  issueDate: '2017-01-25T09:35:17',
  receiver: { isTaxpayer: true, id: '88899990' },
  total: 300000,
  vatTotal: 27272,
  itemCount: 2,
  digestValue: 'yzGYhUx1/XYYzksWB+fPR3Qc50c=',
  cscId: '0001',
  csc: 'ABCD0000000000000000000000000000',
}

const params =
  'nVersion=150&Id=01444444017001001001452822017012515873260988' +
  '&dFeEmiDE=323031372d30312d32355430393a33353a3137&dRucRec=88899990' +
  '&dTotGralOpe=300000&dTotIVA=27272&cItems=2' +
  '&DigestValue=797a4759685578312f5859597a6b7357422b6650523351633530633d&IdCSC=0001'

describe('buildQrUrl', () => {
  it('reproduces the manual example, hash included', () => {
    expect(buildQrUrl(input)).toBe(
      `https://ekuatia.set.gov.py/consultas/qr?${params}` +
        '&cHashQR=97ddbb3c1e7d65af03a70ffe21f2b34846ab1c89e0566c35222086766b7374ed'
    )
  })

  it('points at the test portal in the test environment', () => {
    expect(buildQrUrl({ ...input, environment: 'test' })).toContain(
      'https://ekuatia.set.gov.py/consultas-test/qr?'
    )
  })

  it('names the parameter dNumIDRec for a receiver without RUC', () => {
    const url = buildQrUrl({ ...input, receiver: { isTaxpayer: false, id: '1234567' } })
    expect(url).toContain('&dNumIDRec=1234567&')
    expect(url).not.toContain('dRucRec')
  })

  it('never puts the secret code in the URL', () => {
    expect(buildQrUrl(input)).not.toContain(input.csc)
  })
})
