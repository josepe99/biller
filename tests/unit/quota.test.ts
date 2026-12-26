import { describe, expect, it } from 'vitest'
import { periodOf, previousPeriod, quotaStatus } from '@/lib/plans/quota'

const at = (used: number) => quotaStatus(used, { invoiceQuota: 300, overagePriceGs: 500 })

describe('periodOf', () => {
  it('is the month in Paraguay, not in UTC', () => {
    expect(periodOf(new Date('2027-01-01T01:00:00Z'))).toBe('2026-12')
    expect(periodOf(new Date('2027-01-01T04:00:00Z'))).toBe('2027-01')
  })

  it('has a previous period across years', () => {
    expect(previousPeriod('2027-01')).toBe('2026-12')
    expect(previousPeriod('2026-12')).toBe('2026-11')
  })
})

describe('quotaStatus', () => {
  it.each<[number, string]>([
    [0, 'ok'],
    [239, 'ok'],
    [240, 'warning'],
    [299, 'warning'],
    [300, 'reached'],
    [301, 'reached'],
  ])('with %i of 300 invoices is %s', (used, level) => {
    expect(at(used).level).toBe(level)
  })

  it('charges each invoice above the quota', () => {
    expect(at(300)).toMatchObject({ remaining: 0, overage: 0, overageGs: 0 })
    expect(at(310)).toMatchObject({ overage: 10, overageGs: 5_000, pastCap: false })
  })

  it('stops charging at twice the quota, and flags the company', () => {
    expect(at(600)).toMatchObject({ overageGs: 150_000, pastCap: false })
    expect(at(900)).toMatchObject({ overage: 600, overageGs: 150_000, pastCap: true })
  })
})
