import { Product, CartItem } from '@/lib/types'

export const calculateItemDetails = (product: Product, quantity: number) => {
  const ivaRate = product.iva === 5 ? 0.05 : 0.10
  // Product discount (%): the unit price actually charged. Prices are whole guaraníes.
  const discountPercent = Math.min(Math.max(Number(product.discount) || 0, 0), 100)
  const listPrice = product.price // El precio almacenado ya incluye IVA
  const unitPriceWithIVA = discountPercent > 0 ? Math.round(listPrice * (1 - discountPercent / 100)) : listPrice
  const unitPriceWithoutIVA = unitPriceWithIVA / (1 + ivaRate) // Calculamos el precio sin IVA
  const unitIVAAmount = unitPriceWithIVA - unitPriceWithoutIVA
  const subtotal = quantity * unitPriceWithoutIVA // Base subtotal without IVA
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

export const calculateCartTotals = (cart: CartItem[]) => {
  const subtotalWithoutIva = cart.reduce((sum, item) => sum + item.subtotal, 0)
  const iva5PercentAmount = cart
    .filter(item => item.iva === 5)
    .reduce((sum, item) => sum + (item.lineTotalWithIVA / 21), 0)
  const iva10PercentAmount = cart
    .filter(item => item.iva === 10)
    .reduce((sum, item) => sum + (item.lineTotalWithIVA / 11), 0)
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
    grossTotal
  }
}
