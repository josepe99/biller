/**
 * AI queries (MCP): read-only, one company, admin of a plan that includes it, revocable and logged.
 * The protocol is checked with the official MCP client.
 */
// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const jar = new Map<string, string>()
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
  }),
}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { GET, POST } from '@/app/api/mcp/route'
import { createMcpTokenAction, getMcpOverviewAction, revokeMcpTokenAction } from '@/lib/actions/mcpActions'
import { prisma, unscopedPrisma } from '@/lib/prisma'
import { runAsCompany, setFallbackCompany } from '@/lib/tenant/context'

const URL_ = 'https://biller.test/api/mcp'
const hour = () => new Date(Date.now() + 3_600_000)

interface Shop {
  companyId: string
  adminId: string
}

/** A company with an admin, one product and one sale of 2 units (30.000 Gs) on 2026-12-10. */
async function makeShop(name: string, planCode = 'NEGOCIO_PRO'): Promise<Shop> {
  const { id: companyId } = await unscopedPrisma.company.create({ data: { name, planCode } })
  return runAsCompany(companyId, async () => {
    const admin = await prisma.user.create({
      data: { email: `${name}@test.local`, name, lastname: 'Admin', password: 'x', role: 'ADMIN', deletedAt: null },
    })
    const product = await prisma.product.create({
      data: { name: `Yerba ${name}`, price: 15_000, iva: 10, stock: 2, unity: 'UN', deletedAt: null },
    })
    await prisma.sale.create({
      data: {
        saleNumber: `001-001-${name}`, total: 30_000, subtotal: 27_273, tax: 2_727, userId: admin.id,
        checkoutId: '000000000000000000000002', createdAt: new Date('2026-12-10T15:00:00Z'), deletedAt: null,
        saleItems: { create: [{ productId: product.id, quantity: 2, unitPrice: 15_000, total: 30_000 }] },
      },
    })
    return { companyId, adminId: admin.id }
  })
}

/** Signs in as a user of the shop, the way the browser does (session cookie). */
async function loginAs(shop: Shop, userId = shop.adminId) {
  const session = await runAsCompany(shop.companyId, () =>
    prisma.session.create({ data: { userId, expiresAt: hour(), refreshBefore: hour() } }),
  )
  jar.set('sessionId', session.id)
}

async function tokenFor(shop: Shop) {
  await loginAs(shop)
  const created = await createMcpTokenAction('Claude')
  jar.clear()
  return created
}

const route = (input: any, init?: RequestInit) => {
  const request = new Request(input, init)
  return request.method === 'POST' ? POST(request) : GET()
}

async function connect(token: string) {
  const client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(URL_), {
      fetch: route as typeof fetch,
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  )
  return client
}

const call = async (client: Client, name: string, args: Record<string, unknown> = {}) => {
  const result = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] }
  const text = result.content[0].text
  return { isError: result.isError === true, text, data: result.isError ? null : JSON.parse(text) }
}

const DECEMBER = { from: '2026-12-01', to: '2026-12-31' }

const post = (headers: Record<string, string>) =>
  POST(
    new Request(URL_, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    }),
  )
const statusWith = async (token: string) => (await post({ authorization: `Bearer ${token}` })).status

let ours: Shop
let theirs: Shop

beforeAll(async () => {
  await testDb.setup()
  setFallbackCompany(null)
  ours = await makeShop('ours')
  theirs = await makeShop('theirs')
}, 180_000)
afterAll(() => testDb.teardown())

describe('asking from an AI client', () => {
  it('offers only read tools', async () => {
    const client = await connect((await tokenFor(ours)).token)
    const { tools } = await client.listTools()

    expect(tools.map((t) => t.name).sort()).toEqual(['low_stock', 'sales_by_cashier', 'sales_summary', 'top_products'])
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true)
  })

  it('answers with the data of its own company only', async () => {
    const client = await connect((await tokenFor(ours)).token)

    const summary = await call(client, 'sales_summary', DECEMBER)
    expect(summary.data).toMatchObject({ salesCount: 1, totalGs: 30_000, vatGs: 2_727 })
    expect(summary.data.byDay).toEqual([{ date: '2026-12-10', salesCount: 1, totalGs: 30_000 }])

    const top = await call(client, 'top_products', DECEMBER)
    expect(top.data.products).toEqual([{ name: 'Yerba ours', quantity: 2, totalGs: 30_000 }])
    expect((await call(client, 'low_stock')).data.products).toEqual([{ name: 'Yerba ours', stock: 2 }])
    expect((await call(client, 'sales_by_cashier', DECEMBER)).data.cashiers).toEqual([
      { name: 'ours Admin', salesCount: 1, totalGs: 30_000 },
    ])
  })

  it('ignores a company sent by the client', async () => {
    const client = await connect((await tokenFor(ours)).token)
    const top = await call(client, 'top_products', { ...DECEMBER, companyId: theirs.companyId })
    expect(top.text).not.toContain('theirs')
  })

  it('counts a day as the Paraguayan day', async () => {
    const client = await connect((await tokenFor(ours)).token)
    const day = (date: string) => call(client, 'sales_summary', { from: date, to: date })

    expect((await day('2026-12-10')).data.salesCount).toBe(1)
    expect((await day('2026-12-09')).data.salesCount).toBe(0)
  })

  it('logs every query, the failed ones too', async () => {
    const shop = await makeShop('logged')
    const client = await connect((await tokenFor(shop)).token)
    await call(client, 'sales_summary', DECEMBER)
    const bad = await call(client, 'sales_summary', { from: 'ayer', to: '2026-12-31' })
    expect(bad.isError).toBe(true)

    await loginAs(shop)
    const { queries } = await getMcpOverviewAction()
    expect(queries.map((q) => [q.tool, q.ok])).toEqual([['sales_summary', false], ['sales_summary', true]])
    expect(queries[1].arguments).toEqual(DECEMBER)
  })

  it('still answers when the subscription is cancelled (data stays readable)', async () => {
    const shop = await makeShop('cancelled')
    const { token } = await tokenFor(shop)
    await unscopedPrisma.company.update({ where: { id: shop.companyId }, data: { subscriptionStatus: 'CANCELLED' } })

    const client = await connect(token)
    expect((await call(client, 'sales_summary', DECEMBER)).data.salesCount).toBe(1)
  })
})

describe('who gets in', () => {
  it('refuses a missing, unknown or revoked key', async () => {
    const created = await tokenFor(ours)
    expect((await post({})).status).toBe(401)
    expect(await statusWith('bmcp_nope')).toBe(401)
    expect(await statusWith(created.token)).toBe(200)

    await loginAs(ours)
    await revokeMcpTokenAction(created.id)
    expect(await statusWith(created.token)).toBe(401)
  })

  it('stops working when its owner is no longer an active admin', async () => {
    const shop = await makeShop('demoted')
    const { token } = await tokenFor(shop)
    await runAsCompany(shop.companyId, () => prisma.user.update({ where: { id: shop.adminId }, data: { role: 'CASHIER' } }))
    expect(await statusWith(token)).toBe(403)
  })

  it('stops working when the plan no longer includes it', async () => {
    const shop = await makeShop('downgraded')
    const { token } = await tokenFor(shop)
    await unscopedPrisma.company.update({ where: { id: shop.companyId }, data: { planCode: 'NEGOCIO' } })
    expect(await statusWith(token)).toBe(403)
  })

  it('refuses a browser from another site', async () => {
    const { token } = await tokenFor(ours)
    const headers = { authorization: `Bearer ${token}`, host: 'biller.test' }
    expect((await post({ ...headers, origin: 'https://evil.test' })).status).toBe(403)
  })

  it('offers no server stream', async () => {
    expect((await GET()).status).toBe(405)
  })
})

describe('managing keys', () => {
  it('shows the key once and stores only its hash', async () => {
    const created = await tokenFor(ours)
    expect(created.token).toMatch(/^bmcp_[\w-]{40,}$/)

    await loginAs(ours)
    const overview = await getMcpOverviewAction()
    expect(overview.tokens.length).toBeGreaterThan(0)
    expect(JSON.stringify(overview)).not.toContain(created.token)
    const stored = await unscopedPrisma.mcpToken.findMany({})
    expect(JSON.stringify(stored)).not.toContain(created.token)
  })

  it('is only for admins', async () => {
    const cashier = await runAsCompany(ours.companyId, () =>
      prisma.user.create({ data: { email: 'c@test.local', name: 'C', lastname: 'C', password: 'x', deletedAt: null } }),
    )
    await loginAs(ours, cashier.id)
    await expect(createMcpTokenAction('x')).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(getMcpOverviewAction()).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('is only for plans that include it', async () => {
    const shop = await makeShop('basic', 'EMPRENDEDOR')
    await loginAs(shop)
    await expect(createMcpTokenAction('x')).rejects.toMatchObject({ code: 'NOT_IN_PLAN' })
  })

  it('cannot revoke the key of another company', async () => {
    const created = await tokenFor(ours)
    await loginAs(theirs)
    await revokeMcpTokenAction(created.id)
    expect(await statusWith(created.token)).toBe(200)
  })
})
