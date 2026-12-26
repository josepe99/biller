import { describe, expect, it } from 'vitest'
import { quotaMessage, quotaStatus } from '@/lib/plans/quota'

const message = (used: number) =>
  quotaMessage(quotaStatus(used, { invoiceQuota: 300, overagePriceGs: 500 }))

describe('quotaMessage', () => {
  it('says how many invoices are left', () => {
    expect(message(10)).toBe('10 de 300 facturas electrónicas este mes.')
  })

  it('warns from 80%', () => {
    expect(message(250)).toContain('Te quedan 50')
  })

  it('explains the charge once the quota is used up, without threatening to block', () => {
    expect(message(300)).toContain('Podés seguir facturando')
    expect(message(310)).toContain('10 extra')
    expect(message(310)).toContain('5.000')
  })
})
