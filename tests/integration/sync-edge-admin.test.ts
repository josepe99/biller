// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import {
  createEdgeNodeAction,
  deleteEdgeNodeAction,
  getAssignableCheckoutsAction,
  getEdgeBlocksAction,
  getEdgeNodesAction,
  getRejectedCommandsAction,
  issuePairingCodeAction,
  setEdgeCheckoutsAction,
  setEdgeRevokedAction,
} from '@/lib/actions/edgeNodeActions'
import { authenticateEdge, pairEdge } from '@/lib/sync/edge-auth'
import { applyCommands } from '@/lib/sync/push'
import { makeSyncWorld } from '../helpers/sync-world'
import { makeCheckout, makeUser } from '../helpers/factories'

// The actions read the permissions of the session; here the session is a variable.
let permissions: string[] = []
vi.mock('@/lib/utils/server-auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/utils/server-auth')>()),
  getServerPermissions: async () => permissions,
}))

beforeAll(() => testDb.setup())
afterAll(() => testDb.teardown())
beforeEach(() => {
  permissions = ['settings:manage']
})

let n = 0
const create = async (checkoutIds: string[] = []) => {
  const res = await createEdgeNodeAction({ name: `Admin ${++n} ${Date.now()}`, checkoutIds })
  if (!res.success) throw new Error(res.error)
  return res.edges.find((e) => e.checkouts.map((c) => c.id).join() === checkoutIds.join() && e.name.startsWith(`Admin ${n} `))!
}

describe('permissions', () => {
  it('reading needs settings:read, changing needs settings:update or manage', async () => {
    const checkout = await makeCheckout()

    permissions = []
    expect(await getEdgeNodesAction()).toEqual([])
    expect(await getAssignableCheckoutsAction()).toEqual([])
    expect(await createEdgeNodeAction({ name: 'x', checkoutIds: [] })).toEqual({ success: false, error: 'No autorizado' })

    permissions = ['settings:read']
    expect(await getEdgeNodesAction()).toEqual(expect.any(Array))
    expect(await createEdgeNodeAction({ name: 'x', checkoutIds: [checkout.id] })).toEqual({ success: false, error: 'No autorizado' })
    expect((await getAssignableCheckoutsAction()).length).toBeGreaterThan(0)

    permissions = ['settings:update']
    expect((await createEdgeNodeAction({ name: `Con update ${Date.now()}`, checkoutIds: [] })).success).toBe(true)
  })

  it('every changing action refuses an unauthorized session', async () => {
    const edge = await create()
    permissions = ['settings:read']
    const denied = { success: false, error: 'No autorizado' }
    expect(await setEdgeCheckoutsAction(edge.id, [])).toEqual(denied)
    expect(await issuePairingCodeAction(edge.id)).toEqual(denied)
    expect(await setEdgeRevokedAction(edge.id, true)).toEqual(denied)
    expect(await deleteEdgeNodeAction(edge.id)).toEqual(denied)
    permissions = []
    expect(await getEdgeBlocksAction(edge.id)).toEqual([])
    expect(await getRejectedCommandsAction(edge.id)).toEqual([])
  })
})

describe('creating and listing', () => {
  it('returns the new list and the checkouts with their owner', async () => {
    const checkout = await makeCheckout()
    const res = await createEdgeNodeAction({ name: `Local ${Date.now()}`, checkoutIds: [checkout.id] })
    expect(res.success).toBe(true)
    if (!res.success) return
    const row = res.edges.find((e) => e.checkouts.some((c) => c.id === checkout.id))!
    expect(row).toMatchObject({ status: 'ACTIVE', paired: false, rejectedCount: 0, lastSeenAt: null })
    expect(res.checkouts.find((c) => c.id === checkout.id)?.edgeNodeId).toBe(row.id)
  })

  it('turns a rule violation into a readable message instead of throwing', async () => {
    const checkout = await makeCheckout()
    await createEdgeNodeAction({ name: `Dueño ${Date.now()}`, checkoutIds: [checkout.id] })
    const second = await createEdgeNodeAction({ name: `Otro ${Date.now()}`, checkoutIds: [checkout.id] })
    expect(second).toMatchObject({ success: false, error: expect.stringContaining('ya pertenece a otro servidor local') })
    expect(await createEdgeNodeAction({ name: '   ', checkoutIds: [] })).toMatchObject({ success: false, error: expect.stringContaining('nombre') })
  })

  it('moving checkouts is reflected in the list', async () => {
    const a = await makeCheckout()
    const b = await makeCheckout()
    const edge = await create([a.id])
    const res = await setEdgeCheckoutsAction(edge.id, [b.id])
    expect(res.success && res.edges.find((e) => e.id === edge.id)!.checkouts.map((c) => c.id)).toEqual([b.id])
    expect(res.success && res.checkouts.find((c) => c.id === a.id)!.edgeNodeId).toBeNull()
  })
})

describe('pairing, revoking and deleting', () => {
  it('the code is shown once and works once', async () => {
    const edge = await create()
    const res = await issuePairingCodeAction(edge.id)
    expect(res.success).toBe(true)
    if (!res.success) return
    expect(res.code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/)
    await expect(pairEdge({ code: res.code, version: '1' })).resolves.toBeTruthy()
    await expect(pairEdge({ code: res.code, version: '1' })).rejects.toMatchObject({ code: 'INVALID_PAIRING_CODE' })
    expect((await getEdgeNodesAction()).find((e) => e.id === edge.id)!.paired).toBe(true)
  })

  it('revoking stops the edge at once and reactivating lets it back in', async () => {
    const edge = await create()
    const { code } = (await issuePairingCodeAction(edge.id)) as { code: string }
    const { apiKey } = await pairEdge({ code, version: '1' })
    const headers = new Headers({ authorization: `Bearer ${apiKey}`, 'x-edge-id': edge.id })

    await setEdgeRevokedAction(edge.id, true)
    await expect(authenticateEdge(headers)).rejects.toMatchObject({ status: 403 })
    expect((await getEdgeNodesAction()).find((e) => e.id === edge.id)!.status).toBe('REVOKED')

    await setEdgeRevokedAction(edge.id, false)
    await expect(authenticateEdge(headers)).resolves.toBeTruthy()
  })

  it('deleting removes it from the list and frees its checkouts', async () => {
    const checkout = await makeCheckout()
    const edge = await create([checkout.id])
    const res = await deleteEdgeNodeAction(edge.id)
    expect(res.success && res.edges.some((e) => e.id === edge.id)).toBe(false)
    expect(res.success && res.checkouts.find((c) => c.id === checkout.id)!.edgeNodeId).toBeNull()
  })
})

describe('detail: numbering gaps and rejected commands', () => {
  it('reports used, remaining and the numbers that were skipped inside a block', async () => {
    const w = await makeSyncWorld({ blockSize: 10 })
    const reg = (await applyCommands(w.edge, [w.openCmd().command]))[0].cloudId!
    // numbers 1,2 and 4 are sold; 3 is skipped (e.g. a ticket that was printed and voided)
    for (const seq of [w.block.fromSeq, w.block.fromSeq + 1, w.block.fromSeq + 3]) {
      const sale = w.saleCmd({ registerRef: { cloudId: reg }, saleNumber: w.numberOf(seq) })
      expect((await applyCommands(w.edge, [sale.command]))[0].status).toBe('APPLIED')
    }

    const [block] = await getEdgeBlocksAction(w.edge.id)
    expect(block).toMatchObject({ checkoutName: w.checkout.name, fromSeq: w.block.fromSeq, toSeq: w.block.toSeq, used: 3, remaining: 6 })
    expect(block.gaps).toEqual([w.block.fromSeq + 2])
  })

  it('a block nothing was sold from has no gaps and everything remaining', async () => {
    const w = await makeSyncWorld({ blockSize: 5 })
    const [block] = await getEdgeBlocksAction(w.edge.id)
    expect(block).toMatchObject({ used: 0, remaining: 5, gaps: [] })
  })

  it('lists the rejected commands with their reason, and counts them on the list', async () => {
    const w = await makeSyncWorld()
    const bad = w.saleCmd({ registerRef: { cloudId: '64b000000000000000000000' } }) // register that does not exist
    await applyCommands(w.edge, [bad.command])
    const rejected = await getRejectedCommandsAction(w.edge.id)
    expect(rejected).toHaveLength(1)
    expect(rejected[0]).toMatchObject({ type: 'sale.complete', code: 'UNKNOWN_REF', message: expect.any(String) })
    expect((await getEdgeNodesAction()).find((e) => e.id === w.edge.id)!.rejectedCount).toBe(1)
  })

  it('does not mix edges', async () => {
    const a = await makeSyncWorld()
    const b = await makeSyncWorld()
    await applyCommands(a.edge, [a.saleCmd({ registerRef: { cloudId: '64b000000000000000000000' } }).command])
    expect(await getRejectedCommandsAction(b.edge.id)).toEqual([])
    expect((await getEdgeBlocksAction(b.edge.id)).every((blk) => blk.id !== undefined)).toBe(true)
    expect(await makeUser()).toBeTruthy()
  })
})
