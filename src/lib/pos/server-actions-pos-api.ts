import type {
  CustomerRecord,
  CustomerSuggestion,
  Paginated,
  PosApi,
  Product,
  SaleView,
} from '@biller/pos-core'
import {
  addSaleDraftItemAction,
  chargeSaleDraftAction,
  getSaleDraftAction,
  removeSaleDraftItemAction,
  setSaleDraftCustomerAction,
  setSaleDraftItemQuantityAction,
} from '@/lib/actions/saleDraftActions'
import { getProductByBarcodeAction, getProductsPageAction } from '@/lib/actions/productActions'
import { findCustomerByRuc, suggestCustomersAction } from '@/lib/actions/customerActions'
import { getSaleViewAction } from '@/lib/actions/saleActions'
import { isInvoiceEmailConfiguredAction } from '@/lib/actions/emailActions'
import { chargeWithPosAction, getPosPublicConfigAction } from '@/lib/actions/pos'

/**
 * `PosApi` of the cloud app: every method is a call to an existing Server Action (the cloud keeps
 * using Server Actions; only the edge server needs a REST API). The POS components never import
 * these actions directly, they go through `usePosApi()`.
 */
export const serverActionsPosApi: PosApi = {
  draft: {
    get: () => getSaleDraftAction(),
    addItem: (productId, quantity = 1) => addSaleDraftItemAction(productId, quantity),
    setQuantity: (productId, quantity, adminPassword) =>
      setSaleDraftItemQuantityAction(productId, quantity, adminPassword),
    removeItem: (productId, adminPassword) => removeSaleDraftItemAction(productId, adminPassword),
    setCustomer: (customerId) => setSaleDraftCustomerAction(customerId),
    charge: (payments) => chargeSaleDraftAction(payments),
  },
  catalog: {
    productByBarcode: async (code) => (await getProductByBarcodeAction(code)) as Product | null,
    searchProducts: async (query) =>
      (await getProductsPageAction({
        search: query.search,
        page: query.page,
        pageSize: query.pageSize,
      })) as unknown as Paginated<Product>,
    suggestCustomers: async (query) => (await suggestCustomersAction(query)) as CustomerSuggestion[],
    customerByRuc: async (ruc) => (await findCustomerByRuc(ruc)) as unknown as CustomerRecord | null,
  },
  sales: {
    view: async (saleNumber) => (await getSaleViewAction(saleNumber)) as SaleView | null,
  },
  settings: {
    invoiceEmailConfigured: () => isInvoiceEmailConfiguredAction(),
    posTerminal: () => getPosPublicConfigAction(),
    chargeWithTerminal: (input) => chargeWithPosAction(input),
  },
}
