/**
 * `PosApi` straight over the cloud controllers (no cookies, no Server Actions): same behaviour as the
 * Server Actions minus the session lookup. Used by the conformance suite and by sync code tests.
 */
import type { PosApi, Result } from '@biller/pos-core'
import { CustomError } from '@/lib/error/custom-error'
import { SaleDraftController } from '@/lib/controllers/saleDraft.controller'
import { ProductController } from '@/lib/controllers/product.controller'
import { customerController } from '@/lib/controllers/customer.controller'
import { loadSaleView } from '@/lib/services/sale-view.service'
import { getActiveEmailConfig } from '@/lib/services/connections.service'
import { chargeSaleOnPos } from '@/lib/services/pos/charge.service'
import { getPosConfig } from '@/lib/services/pos/pos.service'
import { toPublicPosConfig } from '@/lib/constants/pos'

async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (error) {
    if (error instanceof CustomError) return { ok: false, code: error.code, message: error.message }
    console.error('DirectPosApi unexpected error:', error)
    return { ok: false, code: 'UNEXPECTED', message: 'No se pudo completar la operación.' }
  }
}

export function directPosApi(userId: string): PosApi {
  const cart = () => new SaleDraftController(userId)
  const products = new ProductController()
  return {
    draft: {
      get: () => run(() => cart().get()),
      addItem: (productId, quantity = 1) => run(() => cart().addItem(productId, quantity)),
      setQuantity: (productId, quantity, adminPassword) => run(() => cart().setQuantity(productId, quantity, adminPassword)),
      removeItem: (productId, adminPassword) => run(() => cart().removeItem(productId, adminPassword)),
      setCustomer: (customerId) => run(() => cart().setCustomer(customerId)),
      charge: (payments) => run(() => cart().charge(payments)),
    },
    catalog: {
      productByBarcode: async (code) => ((await products.getProductByBarcode(code.trim())) as any) ?? null,
      searchProducts: async (query) => (await products.getProductsPage(query)) as any,
      suggestCustomers: async (query) => (await customerController.suggest(query, 8)) as any,
      customerByRuc: async (ruc) => ((await customerController.findByRuc(ruc)) as any) ?? null,
    },
    sales: {
      view: (saleNumber) => loadSaleView(userId, saleNumber),
    },
    settings: {
      invoiceEmailConfigured: async () => (await getActiveEmailConfig()) !== null,
      posTerminal: async () => toPublicPosConfig(await getPosConfig()),
      chargeWithTerminal: (input) => chargeSaleOnPos(userId, { ...input, method: input.method as any }),
    },
  }
}
