import { beforeAll, describe, expect, it } from 'vitest'
import { issueInvoice, type InvoiceInput } from '@/lib/sifen/invoice'
import { schemaErrors } from '../helpers/sifen-xsd'
import { createTestCertificate } from '../helpers/test-certificate'

const csc = { id: '0001', secret: 'ABCD0000000000000000000000000000' }

const invoice: InvoiceInput = {
  environment: 'production',
  issuer: {
    ruc: '80012345',
    rucCheckDigit: 0,
    taxpayerType: 2,
    name: 'Despensa San José S.A.',
    address: 'Avda. Mariscal López',
    houseNumber: 1234,
    departmentCode: 1,
    departmentName: 'CAPITAL',
    cityCode: 1,
    cityName: 'ASUNCION (DISTRITO)',
    phone: '021555000',
    email: 'facturas@example.com',
    activities: [{ code: '47111', description: 'Comercio al por menor en despensas' }],
  },
  timbrado: { number: 12345678, startDate: '2026-01-01', establishment: '001', expeditionPoint: '001' },
  number: 25,
  issueDate: '2026-12-25T10:30:00',
  signatureDate: '2026-12-25T10:30:05',
  securityCode: '123456789',
  receiver: { kind: 'anonymous' },
  items: [
    { code: '7801', description: 'Yerba 500 g', quantity: 2, unitPrice: 11000, vatRate: 10 },
    { code: '7802', description: 'Arroz <1 kg> & más', quantity: 1, unitPrice: 10500, vatRate: 5 },
    { code: '7803', description: 'Libro', quantity: 1, unitPrice: 5000, vatRate: 0 },
  ],
  payments: [{ method: 'CASH', amount: 37500 }],
}

let credentials: ReturnType<typeof createTestCertificate>
beforeAll(() => {
  credentials = createTestCertificate()
})

const issue = (over: Partial<InvoiceInput> = {}) =>
  issueInvoice({ ...invoice, ...over }, credentials, csc)
const tag = (xml: string, name: string) =>
  [...xml.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`, 'g'))].map((match) => match[1])

describe('issueInvoice', () => {
  it('produces a signed document that is valid for the official schema', async () => {
    const { xml } = issue()

    expect(await schemaErrors(xml)).toEqual([])
  })

  it.each<[string, Partial<InvoiceInput>]>([
    [
      'a taxpayer receiver',
      { receiver: { kind: 'taxpayer', ruc: '80099999', checkDigit: 1, taxpayerType: 2, name: 'Cliente S.R.L.' } },
    ],
    ['an identity card receiver', { receiver: { kind: 'identity-card', number: '1234567', name: 'Juan Pérez' } }],
    ['a credit card', { payments: [{ method: 'CREDIT_CARD', amount: 37500 }] }],
    ['a debit card', { payments: [{ method: 'DEBIT_CARD', amount: 37500 }] }],
    ['a wallet and a transfer', { payments: [{ method: 'TIGO_MONEY', amount: 30000 }, { method: 'BANK_TRANSFER', amount: 7500 }] }],
    ['a QR payment', { payments: [{ method: 'QR_PAYMENT', amount: 37500 }] }],
    ['a cheque', { payments: [{ method: 'CHEQUE', amount: 37500 }] }],
    ['another method', { payments: [{ method: 'CRYPTO', amount: 37500 }] }],
  ])('stays valid with %s', async (_name, over) => {
    expect(await schemaErrors(issue(over).xml)).toEqual([])
  })

  it('identifies the document with its CDC and QR', () => {
    const { xml, cdc, qrUrl } = issue()

    expect(cdc).toHaveLength(44)
    expect(xml).toContain(`<DE Id="${cdc}">`)
    expect(tag(xml, 'dDVId')).toEqual([cdc[43]])
    expect(tag(xml, 'dCarQR')).toEqual([qrUrl.replaceAll('&', '&amp;')])
    expect(qrUrl).toContain('&dNumIDRec=0&dTotGralOpe=37500&')
  })

  it('splits the VAT included in the price (§E8.2)', () => {
    const { xml, total, vatTotal } = issue()

    expect(total).toBe(37500)
    expect(tag(xml, 'dBasGravIVA')).toEqual(['20000', '10000', '0'])
    expect(tag(xml, 'dLiqIVAItem')).toEqual(['2000', '500', '0'])
    expect(tag(xml, 'dSubExe')).toEqual(['5000'])
    expect(tag(xml, 'dSub5')).toEqual(['10500'])
    expect(tag(xml, 'dSub10')).toEqual(['22000'])
    expect(tag(xml, 'dTotGralOpe')).toEqual(['37500'])
    expect(vatTotal).toBe(2500)
  })

  it('keeps totals equal to the sum of the items when the VAT has decimals', () => {
    const { xml } = issue({
      items: [1, 2, 3].map((n) => ({ code: `${n}`, description: 'Pan', quantity: 1, unitPrice: 1000, vatRate: 10 as const })),
      payments: [{ method: 'CASH', amount: 3000 }],
    })
    const sum = tag(xml, 'dLiqIVAItem').reduce((total, value) => total + Number(value), 0)

    expect(Number(tag(xml, 'dIVA10')[0])).toBeCloseTo(sum, 8)
    for (const value of tag(xml, 'dLiqIVAItem')) expect(value).toMatch(/^\d+(\.\d{1,8})?$/)
  })

  it('labels the issuer and the first item in the test environment (test guide, §2)', async () => {
    const { xml } = issue({ environment: 'test' })
    const legend = 'DOCUMENTO ELECTRÓNICO SIN VALOR COMERCIAL NI FISCAL - GENERADO EN AMBIENTE DE PRUEBA'

    expect(tag(xml, 'dNomEmi')).toEqual([legend])
    expect(tag(xml, 'dDesProSer')[0]).toBe(legend)
    expect(tag(xml, 'dDesProSer')[1]).toContain('Arroz')
    expect(await schemaErrors(xml)).toEqual([])
  })

  it('keeps the real names in production', () => {
    const { xml } = issue()

    expect(tag(xml, 'dNomEmi')).toEqual(['Despensa San José S.A.'])
    expect(tag(xml, 'dDesProSer')[0]).toBe('Yerba 500 g')
  })

  it('writes no line breaks or blanks between tags', () => {
    expect(issue().xml).not.toMatch(/>\s+</)
  })

  it('refuses an anonymous receiver from 60.000.000 Gs (rule 1321)', () => {
    expect(() =>
      issue({
        items: [{ code: '1', description: 'Heladera', quantity: 1, unitPrice: 60_000_000, vatRate: 10 }],
        payments: [{ method: 'CASH', amount: 60_000_000 }],
      })
    ).toThrow(/60/)
  })

  it('refuses payments that do not cover the total', () => {
    expect(() => issue({ payments: [{ method: 'CASH', amount: 100 }] })).toThrow()
  })

  it('refuses an invoice without items', () => {
    expect(() => issue({ items: [] })).toThrow()
  })
})

// Guards the guard: a validator that accepts anything would hide every schema bug.
describe('schema validation', () => {
  it.each<[string, (xml: string) => string]>([
    ['a missing field', (xml) => xml.replace(/<dNumTim>\d+<\/dNumTim>/, '')],
    ['an unknown field', (xml) => xml.replace('<dSisFact>', '<dNope>1</dNope><dSisFact>')],
    ['a value out of range', (xml) => xml.replace('<iTiDE>1</iTiDE>', '<iTiDE>99</iTiDE>')],
    ['a missing QR', (xml) => xml.replace(/<gCamFuFD>.*<\/gCamFuFD>/, '')],
  ])('rejects %s', async (_name, damage) => {
    expect(await schemaErrors(damage(issue().xml))).not.toEqual([])
  })
})
