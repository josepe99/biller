/**
 * Plan catalog. The values live in the `Plan` collection, so prices and limits change without a
 * deploy; the list below is what a new database is filled with.
 */

export type PlanCode = 'EMPRENDEDOR' | 'NEGOCIO' | 'NEGOCIO_PRO'

export interface PlanDefinition {
  code: string
  name: string
  priceGs: number
  includedUsers: number
  /** null = the plan does not sell extra users */
  extraUserPriceGs: number | null
  invoiceQuota: number
  overagePriceGs: number
  customRoles: boolean
  fullReports: boolean
  mcp: boolean
}

export const DEFAULT_PLANS: PlanDefinition[] = [
  { code: 'EMPRENDEDOR', name: 'Emprendedor', priceGs: 149_000, includedUsers: 3, extraUserPriceGs: null, invoiceQuota: 300, overagePriceGs: 500, customRoles: false, fullReports: false, mcp: false },
  { code: 'NEGOCIO', name: 'Negocio', priceGs: 299_000, includedUsers: 5, extraUserPriceGs: 15_000, invoiceQuota: 500, overagePriceGs: 500, customRoles: true, fullReports: true, mcp: false },
  { code: 'NEGOCIO_PRO', name: 'Negocio Pro', priceGs: 769_000, includedUsers: 10, extraUserPriceGs: null, invoiceQuota: 1150, overagePriceGs: 500, customRoles: true, fullReports: true, mcp: true },
]

export const PLAN_CODES = DEFAULT_PLANS.map((plan) => plan.code)

/** Anything other than ACTIVE is treated as cancelled, so a typo in the database never grants access. */
export const isActiveStatus = (status: string) => status.trim().toUpperCase() === 'ACTIVE'

/** Plan price plus the extra users, where the plan sells them. */
export const monthlyChargeGs = (plan: PlanDefinition, extraUsers: number) =>
  plan.priceGs + (plan.extraUserPriceGs ?? 0) * Math.max(0, extraUsers)

/** What one company may do: its plan plus its own subscription. */
export function entitlementsOf(plan: PlanDefinition, company: { subscriptionStatus: string }) {
  return {
    planCode: plan.code,
    planName: plan.name,
    active: isActiveStatus(company.subscriptionStatus),
    priceGs: plan.priceGs,
    includedUsers: plan.includedUsers,
    extraUserPriceGs: plan.extraUserPriceGs,
    /** null = no limit: users above the included ones are charged */
    userLimit: plan.extraUserPriceGs === null ? plan.includedUsers : null,
    customRoles: plan.customRoles,
    fullReports: plan.fullReports,
    mcp: plan.mcp,
    invoiceQuota: plan.invoiceQuota,
    overagePriceGs: plan.overagePriceGs,
  }
}

export type Entitlements = ReturnType<typeof entitlementsOf>
