/**
 * Helpers of the end-to-end scenarios: the cloud's database (Prisma), the edge's HTTP API, and Docker control of the
 * link between them. Docker lives in WSL on Windows.
 */
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createHttpPosApi, type PosApi } from '@biller/pos-core'
import { prisma } from '@/lib/prisma'
import { createEdgeNode, issuePairingCode, setEdgeCheckouts } from '@/lib/sync/edge-auth'
import { makeCheckout, makeProduct, makeUser as makeUserBase, CASHIER_PASSWORD } from '../helpers/factories'
import { cookieFetch } from '../edge/edge-client'

export const EDGE_URL = 'http://localhost:18081'
export const EDGE_CONTAINER = 'biller-e2e-edge-1'
const LINK_NETWORK = 'biller-e2e_back'
const EDGE_CLI = '/cargo-target/debug/biller-edge --config /etc/biller/biller-edge.toml'

export function sh(command: string): string {
  const args = process.platform === 'win32' ? ['-d', 'Ubuntu', '--', 'bash', '-lc', command] : ['-lc', command]
  return execFileSync(process.platform === 'win32' ? 'wsl' : 'bash', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

export async function waitFor<T>(what: string, fn: () => Promise<T | null | undefined | false>, ms = 30_000, every = 250): Promise<T> {
  const until = Date.now() + ms
  let last: unknown
  while (Date.now() < until) {
    try {
      const v = await fn()
      if (v) return v
    } catch (e) {
      last = e
    }
    await new Promise((r) => setTimeout(r, every))
  }
  throw new Error(`timed out after ${ms} ms waiting for: ${what}${last ? ` (${String(last)})` : ''}`)
}

/* ------------------------------- the link ------------------------------- */

/** Cuts the edge off from the cloud (the edge keeps running and keeps its HTTP port). */
export const cutLink = () => void sh(`docker network disconnect ${LINK_NETWORK} ${EDGE_CONTAINER}`)
export const restoreLink = () => void sh(`docker network connect ${LINK_NETWORK} ${EDGE_CONTAINER}`)
export const linkIsUp = () => sh(`docker inspect -f '{{json .NetworkSettings.Networks}}' ${EDGE_CONTAINER}`).includes(LINK_NETWORK)

export async function edgeHealthy(): Promise<boolean> {
  try {
    return (await fetch(`${EDGE_URL}/v1/health`)).ok
  } catch {
    return false
  }
}

/* ------------------------------ edge process ------------------------------ */

export const edgeCli = (args: string) => sh(`docker exec ${EDGE_CONTAINER} ${EDGE_CLI} ${args}`)

export async function restartEdge() {
  sh(`docker restart ${EDGE_CONTAINER}`)
  await waitFor('edge to answer', edgeHealthy, 120_000, 1000)
}

/** Commands still in the edge's outbox, as the `export-outbox` rescue command writes them. */
export function edgeOutbox(): { id: string; type: string; occurred_at: string; payload: any; status: string; code: string | null; cloud_id: string | null }[] {
  edgeCli('export-outbox --out /tmp/outbox.json')
  return JSON.parse(sh(`docker exec ${EDGE_CONTAINER} cat /tmp/outbox.json`))
}

/* -------------------------------- the world -------------------------------- */

/** Emails are unique per run so the scenarios can be repeated against the same stack. */
const RUN = randomUUID().slice(0, 8)
let userCounter = 0
export const makeUser = () => makeUserBase({ email: `e2e-${RUN}-${++userCounter}@test.local` })

const PERMISSIONS = ['products:read', 'customers:create', 'customers:read', 'cashRegister:create', 'cashRegister:update', 'sales:read']

/** A role (with the permissions a cashier needs on the edge) shared by every cashier of the run. */
let roleId: string | null = null
async function cashierRole() {
  if (roleId) return roleId
  const tag = randomUUID().slice(0, 6)
  const role = await prisma.role.create({ data: { name: `E2E Cajero ${tag}`, deletedAt: null } })
  for (const name of PERMISSIONS) {
    const [resource, action] = name.split(':')
    const perm = await prisma.permission.upsert({
      where: { name },
      update: { deletedAt: null },
      create: { name, resource, action, deletedAt: null },
    })
    await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: perm.id, deletedAt: null } })
  }
  roleId = role.id
  return role.id
}

export interface Operator {
  email: string
  password: string
  userId: string
}

let edgeRow: { id: string } | null = null
let operator: Operator | null = null

/**
 * Start from zero so every run is repeatable: empty every collection of the cloud database (indexes stay) and wipe the
 * edge's local database. The edge is restarted by `pairTheEdge` right after.
 */
async function resetStack() {
  const listed = (await prisma.$runCommandRaw({ listCollections: 1, nameOnly: true })) as { cursor: { firstBatch: { name: string }[] } }
  for (const { name } of listed.cursor.firstBatch) {
    if (name.startsWith('system.')) continue
    await prisma.$runCommandRaw({ delete: name, deletes: [{ q: {}, limit: 0 }] })
  }
  edgeCli('wipe --yes')
}
/**
 * Creates the edge node in the cloud, pairs the running edge with it and restarts it so the engine starts.
 * Returns an operator (a cashier that exists before pairing) whose session can ask the edge to sync.
 */
export async function pairTheEdge(): Promise<{ edgeId: string; operator: Operator }> {
  if (edgeRow && operator) return { edgeId: edgeRow.id, operator }
  await resetStack()
  const role = await cashierRole()
  const user = await makeUser()
  await prisma.userRoleAssignment.create({ data: { userId: user.id, roleId: role, deletedAt: null } })
  const checkout = await makeCheckout({ name: 'Caja operador' })
  const edge = await createEdgeNode({ name: `E2E edge ${randomUUID().slice(0, 6)}`, checkoutIds: [checkout.id] })
  const { code } = await issuePairingCode(edge.id)
  edgeCli(`pair --code ${code} --cloud-url http://cloud:3000 --name e2e-edge`)
  await restartEdge()
  edgeRow = edge
  operator = { email: user.email, password: CASHIER_PASSWORD, userId: user.id }
  return { edgeId: edge.id, operator }
}

/** Fetch with its own session cookie, logged in as `email` on the edge. */
export async function loginOnEdge(email: string, password: string) {
  const jar = cookieFetch()
  const res = await jar(`${EDGE_URL}/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  if (!res.ok) throw new Error(`edge login failed (${res.status}): ${await res.text()}`)
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await jar(`${EDGE_URL}${path}`, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
    return { status: r.status, body: await r.json().catch(() => null) }
  }
  return { jar, call, api: createHttpPosApi({ baseUrl: EDGE_URL, fetch: jar }) as PosApi }
}

/** Asks the edge to sync now (needs any session). */
export async function syncNow(session: Awaited<ReturnType<typeof loginOnEdge>>) {
  await session.call('POST', '/v1/sync/run')
}

export interface Store {
  cashier: { id: string; email: string; password: string }
  checkout: { id: string; name: string }
  products: { id: string; name: string; price: number }[]
  session: Awaited<ReturnType<typeof loginOnEdge>>
  api: PosApi
}

/**
 * A fresh cashier with their own checkout and products, ready to sell ON THE EDGE (it waits until the edge has
 * downloaded them), and an open register. Uses the operator's session to make the edge sync.
 */
export async function newStore(opts: { openRegister?: boolean } = {}): Promise<Store> {
  if (!linkIsUp()) restoreLink() // a scenario that failed half way must not poison the next one
  const { edgeId, operator } = await pairTheEdge()
  const role = await cashierRole()
  const user = await makeUser()
  await prisma.userRoleAssignment.create({ data: { userId: user.id, roleId: role, deletedAt: null } })
  const checkout = await makeCheckout()
  const current = await prisma.edgeNode.findUniqueOrThrow({ where: { id: edgeId } })
  await setEdgeCheckouts(edgeId, [...current.checkoutIds, checkout.id])
  const products = [await makeProduct({ price: 11000, iva: 10 }), await makeProduct({ price: 10500, iva: 5 })]

  const op = await loginOnEdge(operator.email, operator.password)
  const session = await waitFor(
    'the edge to download the new cashier, checkout, numbers and products',
    async () => {
      await syncNow(op)
      try {
        const s = await loginOnEdge(user.email, CASHIER_PASSWORD)
        const checkouts = (await s.call('GET', '/v1/checkouts')).body as { id: string }[]
        const status = (await s.call('GET', '/v1/sync/status')).body
        const hasNumbers = (status.blocks ?? []).some((b: any) => b.checkoutId === checkout.id && b.remaining > 0)
        const p = await s.api.catalog.productByBarcode(products[0].barcode ?? '')
        return checkouts?.some((c) => c.id === checkout.id) && hasNumbers && p ? s : null
      } catch {
        return null
      }
    },
    90_000,
    1500,
  )

  if (opts.openRegister !== false) {
    const r = await session.call('POST', '/v1/cash-registers/open', { checkoutId: checkout.id, initialCash: 1000 })
    if (r.status !== 200) throw new Error(`open register failed: ${JSON.stringify(r.body)}`)
  }
  return {
    cashier: { id: user.id, email: user.email, password: CASHIER_PASSWORD },
    checkout: { id: checkout.id, name: checkout.name },
    products: products.map((p) => ({ id: p.id, name: p.name, price: p.price })),
    session,
    api: session.api,
  }
}

export async function sell(store: Store, quantity = 1, productIndex = 0, customerId?: string): Promise<string> {
  const p = store.products[productIndex]
  const added = await store.api.draft.addItem(p.id, quantity)
  if (!added.ok) throw new Error(`addItem: ${added.code} ${added.message}`)
  if (customerId) {
    const c = await store.api.draft.setCustomer(customerId)
    if (!c.ok) throw new Error(`setCustomer: ${c.code}`)
  }
  const charged = await store.api.draft.charge([{ method: 'CASH', amount: p.price * quantity }])
  if (!charged.ok) throw new Error(`charge: ${charged.code} ${charged.message}`)
  return charged.data.saleNumber
}

export { prisma }