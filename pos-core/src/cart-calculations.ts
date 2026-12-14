import type { CartItem, CartLineDetails, Product } from './types'

/**
 * Cart math. Moved here unchanged from src/lib/utils/cart-calculations.ts so the cloud app, the POS
 * single-page app and the Rust edge server (golden vectors: fixtures/cart-vectors.json) all agree.
 * Prices are whole guaranies and are stored WITH IVA included.
 */
export const calculateItemDetails = (
  product: Pick<Product, 'price' | 'iva' | 'discount'>,
  quantity: number,
): CartLineDetails => {
  const ivaRate = product.iva === 5 ? 0.05 : 0.1
  // Product discount (%): the unit price actually charged. Prices are whole guaranies.
  const discountPercent = Math.min(Math.max(Number(product.discount) || 0, 0), 100)
  const listPrice = product.price // the stored price already includes IVA
  const unitPriceWithIVA = discountPercent > 0 ? Math.round(listPrice * (1 - discountPercent / 100)) : listPrice
  const unitPriceWithoutIVA = unitPriceWithIVA / (1 + ivaRate)
  const unitIVAAmount = unitPriceWithIVA - unitPriceWithoutIVA
  const subtotal = quantity * unitPriceWithoutIVA // base subtotal without IVA
  const lineIVAAmount = quantity * unitIVAAmount
  const lineTotalWithIVA = quantity * unitPriceWithIVA
  const lineDiscountAmount = quantity * (listPrice - unitPriceWithIVA)

  return {
    quantity,
    subtotal,
    unitPriceWithIVA,
    unitIVAAmount,
    lineIVAAmount,
    lineTotalWithIVA,
    discountPercent,
    lineDiscountAmount,
  }
}

export const calculateCartTotals = (
  cart: Pick<CartItem, 'iva' | 'subtotal' | 'lineTotalWithIVA' | 'lineDiscountAmount'>[],
) => {
  const subtotalWithoutIva = cart.reduce((sum, item) => sum + item.subtotal, 0)
  const iva5PercentAmount = cart
    .filter((item) => item.iva === 5)
    .reduce((sum, item) => sum + item.lineTotalWithIVA / 21, 0)
  const iva10PercentAmount = cart
    .filter((item) => item.iva === 10)
    .reduce((sum, item) => sum + item.lineTotalWithIVA / 11, 0)
  const totalIvaAmount = iva5PercentAmount + iva10PercentAmount
  const total = cart.reduce((sum, item) => sum + item.lineTotalWithIVA, 0)
  // Savings from product discounts, and the total at list prices (before discounts)
  const discountTotal = cart.reduce((sum, item) => sum + (item.lineDiscountAmount ?? 0), 0)
  const grossTotal = total + discountTotal

  return {
    subtotalWithoutIva,
    iva5PercentAmount,
    iva10PercentAmount,
    totalIvaAmount,
    total,
    discountTotal,
    grossTotal,
  }
}
