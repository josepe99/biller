// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { MAX_BLOCK_SIZE, reserveNumberBlock } from '@/lib/sync/number-blocks'
import { createEdgeNode } from '@/lib/sync/edge-auth'
import { expectValid } from '../helpers/schema'
import { makeCheckout } from '../helpers/factories'

beforeAll(() => testDb.setup())
afterAll(() => testDb.teardown())

let n = 0
async function setup(over: { invoiceSequence?: number } = {}) {
  const checkout = await makeCheckout({ invoiceSequence: over.invoiceSequence ?? 0 })
  const edge = await createEdgeNode({ name: `Bloques ${++n}`, checkoutIds: [checkout.id] })
  return { checkout, edge }
}

describe('reserveNumberBlock', () => {
  it('reserves (last used + 1 .. last used + size) and moves the checkout counter', async () => {
    const { checkout, edge } = await setup({ invoiceSequence: 41 })
    const block = await reserveNumberBlock(edge, { checkoutId: checkout.id, size: 200 })
    expect(block).toMatchObject({ checkoutId: checkout.id, prefix: checkout.invoicePrefix, middle: checkout.invoiceMiddle, fromSeq: 42, toSeq: 241 })
    expectValid('NumberBlockResponse', block)
    expect((await prisma.checkout.findUniqueOrThrow({ where: { id: checkout.id } })).invoiceSequence).toBe(241)

    const stored = await prisma.invoiceNumberBlock.findUniqueOrThrow({ where: { id: block.blockId } })
    expect(stored).toMatchObject({ checkoutId: checkout.id, edgeId: edge.id, fromSeq: 42, toSeq: 241 })
  })

  it('consecutive blocks are contiguous and never overlap', async () => {
    const { checkout, edge } = await setup()
    const a = await reserveNumberBlock(edge, { checkoutId: checkout.id, size: 10 })
    const b = await reserveNumberBlock(edge, { checkoutId: checkout.id, size: 5 })
    expect([a.fromSeq, a.toSeq, b.fromSeq, b.toSeq]).toEqual([1, 10, 11, 15])
  })

  it('20 simultaneous requests get disjoint ranges that add up exactly', async () => {
    const { checkout, edge } = await setup({ invoiceSequence: 100 })
    const blocks = await Promise.all(Array.from({ length: 20 }, () => reserveNumberBlock(edge, { checkoutId: checkout.id, size: 50 })))

    const sorted = [...blocks].sort((x, y) => x.fromSeq - y.fromSeq)
    expect(sorted[0].fromSeq).toBe(101)
    for (let i = 1; i < sorted.length; i++) expect(sorted[i].fromSeq).toBe(sorted[i - 1].toSeq + 1) // contiguous: no overlap, no gap
    expect(sorted[sorted.length - 1].toSeq).toBe(100 + 20 * 50)
    expect((await prisma.checkout.findUniqueOrThrow({ where: { id: checkout.id } })).invoiceSequence).toBe(1100)
    expect(await prisma.invoiceNumberBlock.count({ where: { checkoutId: checkout.id } })).toBe(20)
  })

  it('a block and a cloud sale never share a number (the cloud keeps using the same counter)', async () => {
    const { checkout, edge } = await setup({ invoiceSequence: 5 })
    const block = await reserveNumberBlock(edge, { checkoutId: checkout.id, size: 10 }) // 6..15
    // the cloud would take the next number with the same atomic increment used when charging
    const cloud = await prisma.checkout.update({ where: { id: checkout.id }, data: { invoiceSequence: { increment: 1 } } })
    expect(cloud.invoiceSequence).toBeGreaterThan(block.toSeq)
  })

  it('refuses a checkout that belongs to the cloud or to another edge', async () => {
    const { edge } = await setup()
    const foreign = await makeCheckout()
    await expect(reserveNumberBlock(edge, { checkoutId: foreign.id, size: 10 })).rejects.toMatchObject({ status: 403, code: 'CHECKOUT_NOT_OWNED' })
    // nothing moved
    expect((await prisma.checkout.findUniqueOrThrow({ where: { id: foreign.id } })).invoiceSequence).toBe(0)
    expect(await prisma.invoiceNumberBlock.count({ where: { checkoutId: foreign.id } })).toBe(0)
  })

  it.each([0, -1, 1.5, MAX_BLOCK_SIZE + 1, Number.NaN])('refuses the invalid size %s', async (size) => {
    const { checkout, edge } = await setup()
    await expect(reserveNumberBlock(edge, { checkoutId: checkout.id, size })).rejects.toMatchObject({ status: 400, code: 'INVALID_PAYLOAD' })
    expect((await prisma.checkout.findUniqueOrThrow({ where: { id: checkout.id } })).invoiceSequence).toBe(0)
  })

  it('accepts the maximum size', async () => {
    const { checkout, edge } = await setup()
    const block = await reserveNumberBlock(edge, { checkoutId: checkout.id, size: MAX_BLOCK_SIZE })
    expect(block.toSeq - block.fromSeq + 1).toBe(MAX_BLOCK_SIZE)
  })
})
