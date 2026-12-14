import { describe, expect, it } from 'vitest'
import { calculateCartTotals, calculateItemDetails } from '@/lib/utils/cart-calculations'

// Characterization tests: they pin down what the code does TODAY (prices are whole guaraníes,
// stored WITH IVA). The Rust edge must reproduce these numbers (see pos-core golden vectors).
const product = (price: number, iva: 5 | 10 | number, discount = 0) => ({ price, iva, discount }) as any

describe('calculateItemDetails', () => {
  it('splits a 10% IVA price: stored price already includes IVA', () => {
    const d = calculateItemDetails(product(11000, 10), 3)
    expect(d.unitPriceWithIVA).toBe(11000)
    expect(d.unitIVAAmount).toBeCloseTo(1000, 6)
    expect(d.subtotal).toBeCloseTo(30000, 6) // base without IVA
    expect(d.lineIVAAmount).toBeCloseTo(3000, 6)
    expect(d.lineTotalWithIVA).toBe(33000)
    expect(d.discountPercent).toBe(0)
    expect(d.lineDiscountAmount).toBe(0)
  })

  it('splits a 5% IVA price', () => {
    const d = calculateItemDetails(product(10500, 5), 2)
    expect(d.subtotal).toBeCloseTo(20000, 6)
    expect(d.lineIVAAmount).toBeCloseTo(1000, 6)
    expect(d.lineTotalWithIVA).toBe(21000)
  })

  it('treats any IVA other than 5 as 10%', () => {
    const d = calculateItemDetails(product(11000, 21), 1)
    expect(d.unitIVAAmount).toBeCloseTo(1000, 6)
  })

  it('applies the product discount to the unit price and reports the saving', () => {
    const d = calculateItemDetails(product(10000, 10, 10), 2)
    expect(d.unitPriceWithIVA).toBe(9000)
    expect(d.lineTotalWithIVA).toBe(18000)
    expect(d.discountPercent).toBe(10)
    expect(d.lineDiscountAmount).toBe(2000)
  })

  it('rounds the discounted unit price half up (Math.round)', () => {
    // 1005 * 0.9 = 904.5 -> 905
    expect(calculateItemDetails(product(1005, 10, 10), 1).unitPriceWithIVA).toBe(905)
  })

  it('clamps the discount to 0..100 and ignores garbage', () => {
    expect(calculateItemDetails(product(10000, 10, 150), 1).unitPriceWithIVA).toBe(0)
    expect(calculateItemDetails(product(10000, 10, -5), 1).unitPriceWithIVA).toBe(10000)
    expect(calculateItemDetails(product(10000, 10, undefined as any), 1).discountPercent).toBe(0)
    expect(calculateItemDetails(product(10000, 10, 'abc' as any), 1).discountPercent).toBe(0)
  })
})

describe('calculateCartTotals', () => {
  const line = (price: number, iva: number, qty: number, discount = 0) => ({
    iva,
    ...calculateItemDetails(product(price, iva, discount), qty),
  })

  it('adds IVA per rate: total/21 for 5% and total/11 for 10%', () => {
    const cart = [line(10500, 5, 2), line(11000, 10, 3)] as any[]
    const t = calculateCartTotals(cart)
    expect(t.total).toBe(21000 + 33000)
    expect(t.iva5PercentAmount).toBeCloseTo(21000 / 21, 6)
    expect(t.iva10PercentAmount).toBeCloseTo(33000 / 11, 6)
    expect(t.totalIvaAmount).toBeCloseTo(21000 / 21 + 33000 / 11, 6)
    expect(t.subtotalWithoutIva).toBeCloseTo(20000 + 30000, 6)
  })

  it('reports discounts and the gross (list price) total', () => {
    const cart = [line(10000, 10, 2, 10)] as any[]
    const t = calculateCartTotals(cart)
    expect(t.total).toBe(18000)
    expect(t.discountTotal).toBe(2000)
    expect(t.grossTotal).toBe(20000)
  })

  it('is all zeros for an empty cart', () => {
    expect(calculateCartTotals([])).toEqual({
      subtotalWithoutIva: 0,
      iva5PercentAmount: 0,
      iva10PercentAmount: 0,
      totalIvaAmount: 0,
      total: 0,
      discountTotal: 0,
      grossTotal: 0,
    })
  })
})
