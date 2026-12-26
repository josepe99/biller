import { describe, expect, it } from 'vitest'
import { DEFAULT_PLANS, entitlementsOf, type PlanDefinition } from '@/lib/plans/plans'

const plan = (code: string) => DEFAULT_PLANS.find((p) => p.code === code) as PlanDefinition
const company = (over: { subscriptionStatus?: string } = {}) => ({
  subscriptionStatus: 'ACTIVE',
  ...over,
})

describe('default plans', () => {
  it('match the price list', () => {
    expect(
      DEFAULT_PLANS.map((p) => [p.code, p.priceGs, p.includedUsers, p.extraUserPriceGs, p.invoiceQuota]),
    ).toEqual([
      ['EMPRENDEDOR', 149_000, 3, null, 300],
      ['NEGOCIO', 299_000, 5, 15_000, 500],
      ['NEGOCIO_PRO', 769_000, 10, null, 1150],
    ])
  })
})

describe('entitlementsOf', () => {
  it('gives Emprendedor fixed roles and basic reports', () => {
    expect(entitlementsOf(plan('EMPRENDEDOR'), company())).toMatchObject({
      userLimit: 3, customRoles: false, fullReports: false, mcp: false, active: true,
    })
  })

  it('has a hard user limit only where the plan does not sell extra users', () => {
    expect(entitlementsOf(plan('EMPRENDEDOR'), company())).toMatchObject({ userLimit: 3, extraUserPriceGs: null })
    expect(entitlementsOf(plan('NEGOCIO'), company())).toMatchObject({
      includedUsers: 5, userLimit: null, extraUserPriceGs: 15_000,
    })
  })

  it('is active only when the status says so', () => {
    expect(entitlementsOf(plan('NEGOCIO'), company({ subscriptionStatus: 'CANCELLED' })).active).toBe(false)
    expect(entitlementsOf(plan('NEGOCIO'), company({ subscriptionStatus: 'CANCELED' })).active).toBe(false)
    expect(entitlementsOf(plan('NEGOCIO'), company({ subscriptionStatus: 'active' })).active).toBe(true)
  })
})
