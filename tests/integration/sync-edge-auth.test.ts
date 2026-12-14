// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import {
  PAIRING_CODE_TTL_MS,
  authenticateEdge,
  createEdgeNode,
  deleteEdge,
  issuePairingCode,
  pairEdge,
  revokeEdge,
  setEdgeCheckouts,
} from '@/lib/sync/edge-auth'
import { SyncHttpError } from '@/lib/sync/errors'
import { sha256 } from '@/lib/sync/crypto'
import { makeCheckout } from '../helpers/factories'

beforeAll(() => testDb.setup())
afterAll(() => testDb.teardown())

const headers = (apiKey: string, edgeId: string) =>
  new Headers({ authorization: `Bearer ${apiKey}`, 'x-edge-id': edgeId })

const rejects = async (promise: Promise<unknown>, status: number, code: string) => {
  const error = await promise.then(() => null, (e) => e)
  expect(error).toBeInstanceOf(SyncHttpError)
  expect(error).toMatchObject({ status, code })
}

let n = 0
const newEdge = async (withCheckout = true) => {
  const checkout = withCheckout ? await makeCheckout() : null
  const edge = await createEdgeNode({ name: `Local ${++n}`, checkoutIds: checkout ? [checkout.id] : [] })
  return { edge, checkout }
}

describe('creating an edge node', () => {
  it('takes ownership of its checkouts', async () => {
    const { edge, checkout } = await newEdge()
    expect(edge.checkoutIds).toEqual([checkout!.id])
    expect((await prisma.checkout.findUniqueOrThrow({ where: { id: checkout!.id } })).edgeNodeId).toBe(edge.id)
  })

  it('refuses a duplicated name', async () => {
    await createEdgeNode({ name: 'Duplicado', checkoutIds: [] })
    await expect(createEdgeNode({ name: ' Duplicado ', checkoutIds: [] })).rejects.toMatchObject({ code: 'EDGE_NAME_TAKEN' })
  })

  it('refuses a checkout that belongs to another edge', async () => {
    const { checkout } = await newEdge()
    await expect(createEdgeNode({ name: `Otro ${++n}`, checkoutIds: [checkout!.id] })).rejects.toMatchObject({
      code: 'CHECKOUT_ALREADY_OWNED',
    })
  })

  it('refuses a checkout that does not exist', async () => {
    await expect(createEdgeNode({ name: `Fantasma ${++n}`, checkoutIds: ['64b000000000000000000000'] })).rejects.toMatchObject({
      code: 'CHECKOUT_NOT_FOUND',
    })
  })

  it('refuses checkouts that share the invoice prefix (numbers would collide across the whole database)', async () => {
    const a = await makeCheckout({ prefix: '009', middle: '009' })
    await makeCheckout({ prefix: '009', middle: '009' })
    await expect(createEdgeNode({ name: `Choque ${++n}`, checkoutIds: [a.id] })).rejects.toMatchObject({
      code: 'CHECKOUT_NUMBERING_CONFLICT',
    })
  })

  it('moves checkouts between the cloud and the edge', async () => {
    const { edge, checkout } = await newEdge()
    const extra = await makeCheckout()
    await setEdgeCheckouts(edge.id, [extra.id])
    expect((await prisma.checkout.findUniqueOrThrow({ where: { id: checkout!.id } })).edgeNodeId).toBeNull() // back to the cloud
    expect((await prisma.checkout.findUniqueOrThrow({ where: { id: extra.id } })).edgeNodeId).toBe(edge.id)
    await deleteEdge(edge.id)
    expect((await prisma.checkout.findUniqueOrThrow({ where: { id: extra.id } })).edgeNodeId).toBeNull()
  })
})

describe('pairing', () => {
  it('exchanges a one-time code for an API key and returns the checkouts', async () => {
    const { edge, checkout } = await newEdge()
    const { code } = await issuePairingCode(edge.id)
    expect(code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/)

    const paired = await pairEdge({ code, version: '0.1.0' })
    expect(paired.apiKey).toMatch(/^bk_live_[0-9a-f]{48}$/)
    expect(paired.checkouts.map((c) => c.id)).toEqual([checkout!.id])

    // only hashes are stored: neither the code nor the key
    const stored = await prisma.edgeNode.findUniqueOrThrow({ where: { id: edge.id } })
    expect(stored.apiKeyHash).toBe(sha256(paired.apiKey))
    expect(stored.version).toBe('0.1.0')
    const codes = JSON.stringify(await prisma.edgePairingCode.findMany())
    expect(codes).not.toContain(code)
    expect(JSON.stringify(stored)).not.toContain(paired.apiKey)
  })

  it('works once', async () => {
    const { edge } = await newEdge(false)
    const { code } = await issuePairingCode(edge.id)
    await pairEdge({ code, version: '1' })
    await rejects(pairEdge({ code, version: '1' }), 400, 'INVALID_PAIRING_CODE')
  })

  it('two simultaneous pairings with the same code: exactly one wins', async () => {
    const { edge } = await newEdge(false)
    const { code } = await issuePairingCode(edge.id)
    const results = await Promise.allSettled([pairEdge({ code, version: '1' }), pairEdge({ code, version: '1' })])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  })

  it('expires after 15 minutes', async () => {
    const { edge } = await newEdge(false)
    const issuedAt = new Date('2026-12-14T10:00:00Z')
    const { code } = await issuePairingCode(edge.id, issuedAt)
    await rejects(pairEdge({ code, version: '1' }, new Date(issuedAt.getTime() + PAIRING_CODE_TTL_MS + 1)), 400, 'INVALID_PAIRING_CODE')
    await expect(pairEdge({ code, version: '1' }, new Date(issuedAt.getTime() + PAIRING_CODE_TTL_MS - 1000))).resolves.toBeTruthy()
  })

  it('a new code invalidates the previous unused one', async () => {
    const { edge } = await newEdge(false)
    const first = await issuePairingCode(edge.id)
    const second = await issuePairingCode(edge.id)
    await rejects(pairEdge({ code: first.code, version: '1' }), 400, 'INVALID_PAIRING_CODE')
    await expect(pairEdge({ code: second.code, version: '1' })).resolves.toBeTruthy()
  })

  it('accepts the code typed in lower case with spaces', async () => {
    const { edge } = await newEdge(false)
    const { code } = await issuePairingCode(edge.id)
    await expect(pairEdge({ code: `  ${code.toLowerCase()} `, version: '1' })).resolves.toBeTruthy()
  })

  it('rejects an unknown code', async () => {
    await rejects(pairEdge({ code: 'AAAA-BBBB', version: '1' }), 400, 'INVALID_PAIRING_CODE')
  })
})

describe('authenticating requests', () => {
  const paired = async () => {
    const { edge } = await newEdge(false)
    const { code } = await issuePairingCode(edge.id)
    const { apiKey } = await pairEdge({ code, version: '1' })
    return { edge, apiKey }
  }

  it('accepts the right key and records when the edge was last seen', async () => {
    const { edge, apiKey } = await paired()
    const found = await authenticateEdge(headers(apiKey, edge.id))
    expect(found.id).toBe(edge.id)
    expect((await prisma.edgeNode.findUniqueOrThrow({ where: { id: edge.id } })).lastSeenAt).not.toBeNull()
  })

  it.each([
    ['no headers', () => new Headers()],
    ['a malformed edge id', (k: string) => headers(k, 'not-an-id')],
    ['a wrong key', (_k: string, id: string) => headers('bk_live_wrong', id)],
    ['no Bearer prefix', (k: string, id: string) => new Headers({ authorization: k, 'x-edge-id': id })],
  ])('answers 401 to %s', async (_label, make) => {
    const { edge, apiKey } = await paired()
    await rejects(authenticateEdge(make(apiKey, edge.id)), 401, 'UNAUTHORIZED')
  })

  it('answers 401 (not 404) for an edge that does not exist: nothing to enumerate', async () => {
    await rejects(authenticateEdge(headers('bk_live_x', '64b000000000000000000000')), 401, 'UNAUTHORIZED')
  })

  it('answers 401 for an edge that was never paired', async () => {
    const { edge } = await newEdge(false)
    await rejects(authenticateEdge(headers('bk_live_x', edge.id)), 401, 'UNAUTHORIZED')
  })

  it('answers 403 to a revoked edge, even with the right key', async () => {
    const { edge, apiKey } = await paired()
    await revokeEdge(edge.id)
    await rejects(authenticateEdge(headers(apiKey, edge.id)), 403, 'EDGE_REVOKED')
  })

  it('answers 401 to a deleted edge', async () => {
    const { edge, apiKey } = await paired()
    await deleteEdge(edge.id)
    await rejects(authenticateEdge(headers(apiKey, edge.id)), 401, 'UNAUTHORIZED')
  })

  it('pairing again replaces the key: the old one stops working', async () => {
    const { edge, apiKey: oldKey } = await paired()
    const { code } = await issuePairingCode(edge.id)
    const { apiKey: newKey } = await pairEdge({ code, version: '2' })
    await rejects(authenticateEdge(headers(oldKey, edge.id)), 401, 'UNAUTHORIZED')
    await expect(authenticateEdge(headers(newKey, edge.id))).resolves.toBeTruthy()
  })
})
