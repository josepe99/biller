import { getCurrentUserId } from '@/lib/utils/current-user'
import { userController } from '@/lib/controllers/user.controller'
import { CashRegisterController } from '@/lib/controllers/cashRegister.controller'
import { SaleDraftController } from '@/lib/controllers/saleDraft.controller'
import { getSaleViewAction } from '@/lib/actions/saleActions'
import type { BillingInitialData } from '@/components/features/billing/billing-initial-data'

/**
 * Server-side data of the billing (POS) page: user, open cash register, persisted cart and the
 * invoice opened through `?sale=`. Each piece degrades to `null` instead of failing the page.
 */
export async function loadBillingInitialData(saleNumber?: string | null): Promise<BillingInitialData> {
  const empty: BillingInitialData = { user: null, cashRegister: null, checkout: null, draft: null, viewing: null }
  const userId = await getCurrentUserId()
  if (!userId) return empty

  const [userRes, register, viewing] = await Promise.all([
    userController.getById(userId).catch(() => null),
    new CashRegisterController().getActiveByUser(userId).catch(() => null),
    saleNumber ? getSaleViewAction(saleNumber).catch(() => null) : Promise.resolve(null),
  ])

  const user = userRes?.success && userRes.data && !Array.isArray(userRes.data)
    ? { id: userId, name: userRes.data.name }
    : { id: userId, name: '' }

  const draft = register?.checkoutId
    ? await new SaleDraftController(userId).get().catch(() => null)
    : null

  return {
    user,
    cashRegister: register ? { id: register.id } : null,
    checkout: register?.checkout
      ? {
          id: register.checkout.id,
          invoicePrefix: register.checkout.invoicePrefix,
          invoiceMiddle: register.checkout.invoiceMiddle,
          invoiceSequence: register.checkout.invoiceSequence,
        }
      : null,
    draft,
    viewing,
  }
}
