import { describe, expect, it } from 'vitest'
import { DEFAULT_PLANS, entitlementsOf, type PlanDefinition } from '@/lib/plans/plans'

const plan = (code: string) => DEFAULT_PLANS.find((p) => p.code === code) as PlanDefinition
const company = (over: { subscriptionStatus?: string; extraUsers?: number } = {}) => ({
  subscriptionStatus: 'ACTIVE',
  extraUsers: 0,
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

  it('adds paid extra users only where the plan sells them', () => {
    expect(entitlementsOf(plan('NEGOCIO'), company({ extraUsers: 2 })).userLimit).toBe(7)
    expect(entitlementsOf(plan('EMPRENDEDOR'), company({ extraUsers: 2 })).userLimit).toBe(3)
  })

  it('ignores a negative extra user count', () => {
    expect(entitlementsOf(plan('NEGOCIO'), company({ extraUsers: -4 })).userLimit).toBe(5)
  })

  it('is active only when the status says so', () => {
    expect(entitlementsOf(plan('NEGOCIO'), company({ subscriptionStatus: 'CANCELLED' })).active).toBe(false)
    expect(entitlementsOf(plan('NEGOCIO'), company({ subscriptionStatus: 'CANCELED' })).active).toBe(false)
    expect(entitlementsOf(plan('NEGOCIO'), company({ subscriptionStatus: 'active' })).active).toBe(true)
  })
})
