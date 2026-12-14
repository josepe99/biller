import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { calculateCartTotals, calculateItemDetails, computeSaleTotals } from '@biller/pos-core'
import { buildVectors } from '../../pos-core/scripts/gen-cart-vectors'

const file = path.resolve(__dirname, '../../pos-core/fixtures/cart-vectors.json')
const stored = JSON.parse(readFileSync(file, 'utf8'))

/**
 * The fixture is the contract the Rust edge must meet. If one of these fails you changed the money
 * math: regenerate on purpose (`npx tsx pos-core/scripts/gen-cart-vectors.ts`) AND update the Rust side.
 */
describe('golden vectors (pos-core/fixtures/cart-vectors.json)', () => {
  it('has the expected size', () => {
    expect(stored.items.length).toBeGreaterThanOrEqual(400)
    expect(stored.carts.length).toBeGreaterThanOrEqual(60)
    expect(stored.saleTotals.length).toBeGreaterThanOrEqual(60)
  })

  it('the item math still produces the stored numbers (exact)', () => {
    for (const v of stored.items) {
      expect(calculateItemDetails(v.input, v.input.quantity)).toEqual(v.output)
    }
  })

  it('the cart totals still produce the stored numbers (exact)', () => {
    for (const v of stored.carts) {
      const cart = v.lines.map((l: any) => ({ iva: l.iva, ...calculateItemDetails(l, l.quantity) }))
      expect(calculateCartTotals(cart)).toEqual(v.output)
    }
  })

  it('the sale totals still produce the stored numbers (exact)', () => {
    for (const v of stored.saleTotals) {
      expect(computeSaleTotals(v.lines)).toEqual(v.output)
    }
  })

  it('regenerating gives exactly the committed file (deterministic generator)', () => {
    expect(JSON.parse(JSON.stringify(buildVectors()))).toEqual(stored)
  })

  it('covers the interesting edge cases', () => {
    const inputs = stored.items.map((v: any) => v.input)
    expect(inputs.some((i: any) => i.discount === 100)).toBe(true) // free product
    expect(inputs.some((i: any) => i.discount > 100)).toBe(true) // clamped
    expect(inputs.some((i: any) => i.discount < 0)).toBe(true) // clamped
    expect(inputs.some((i: any) => i.iva === 5)).toBe(true)
    expect(inputs.some((i: any) => i.iva === 21)).toBe(true) // treated as 10%
    expect(stored.saleTotals.some((v: any) => v.lines.some((l: any) => l.listPrice === null))).toBe(true)
  })
})
