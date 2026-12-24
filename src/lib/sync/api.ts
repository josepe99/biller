import { after } from 'next/server'
import type { EdgeNode } from '@prisma/client'
import { sendInvoiceEmail } from '@/lib/services/invoice-email-sender.service'
import { runAsCompany } from '@/lib/tenant/context'
import { authenticateEdge, pairEdge, touchEdge } from './edge-auth'
import { clientIp, handleSync, rateLimit, readJson } from './http'
import { reserveNumberBlock } from './number-blocks'
import { mapCheckout, pullPage } from './pull'
import { applyCommands, type Command } from './push'
import { validateMessage } from './validate'

/**
 * The sync API as functions over `Request` (the files in src/app/api/sync/** only delegate here, so the
 * logic can be tested without a running server).
 *
 * This is a REST API on purpose: its client is the Rust edge server, not a browser, so Server Actions do
 * not apply (documented exception to the "Server Actions first" rule of CLAUDE.md).
 */

/** Per edge, per minute. A healthy edge sends a handful of requests every few seconds. */
const EDGE_REQUESTS_PER_MINUTE = 1200
/** Per IP, per minute, on the only unauthenticated endpoint (brute forcing pairing codes). */
const PAIR_ATTEMPTS_PER_MINUTE = 10

/** Authenticates the local server and runs the request inside its company. */
async function authed<T>(request: Request, work: (edge: EdgeNode) => Promise<T>): Promise<T> {
  const edge = await authenticateEdge(request.headers)
  rateLimit(`edge:${edge.id}`, EDGE_REQUESTS_PER_MINUTE, 60_000)
  return runAsCompany(edge.companyId, () => work(edge))
}

/** Emails the invoice once the sale is stored; never delays or fails the sync response. */
async function emailInvoice(saleNumber: string) {
  try {
    const sent = await sendInvoiceEmail(saleNumber)
    if (sent.status === 'failed') console.error(`[invoice-email] ${saleNumber} not sent:`, sent.failures)
  } catch (error) {
    console.error(`[invoice-email] ${saleNumber} failed:`, error)
  }
}

export const syncApi = {
  pair: (request: Request) =>
    handleSync(async () => {
      rateLimit(`pair:${clientIp(request)}`, PAIR_ATTEMPTS_PER_MINUTE, 60_000)
      const body = validateMessage<{ code: string; name: string; version: string }>('PairRequest', await readJson(request))
      const { edge, apiKey, checkouts, serverTime } = await pairEdge({ code: body.code, version: body.version })
      return { edgeId: edge.id, apiKey, checkouts: checkouts.map(mapCheckout), serverTime: serverTime.toISOString() }
    }),

  time: (request: Request) =>
    handleSync(() => authed(request, async () => ({ serverTime: new Date().toISOString() }))),

  pull: (request: Request) =>
    handleSync(() => authed(request, async (edge) => {
      const q = new URL(request.url).searchParams
      const page = await pullPage(edge, {
        entity: q.get('entity') ?? '',
        cursor: q.get('cursor'),
        limit: Number(q.get('limit') ?? 0),
      })
      await touchEdge(edge.id, 'lastPullAt')
      return page
    })),

  numberBlocks: (request: Request) =>
    handleSync(() => authed(request, async (edge) => {
      const body = validateMessage<{ checkoutId: string; size: number }>('NumberBlockRequest', await readJson(request))
      return reserveNumberBlock(edge, body)
    })),

  push: (request: Request) =>
    handleSync(() => authed(request, async (edge) => {
      const body = validateMessage<{ commands: Command[] }>('PushRequest', await readJson(request))
      // runs after the response, so the company has to be passed along
      const email = (saleNumber: string) => runAsCompany(edge.companyId, () => emailInvoice(saleNumber))
      const results = await applyCommands(edge, body.commands, {
        onSaleApplied: ({ saleNumber }) => {
          try {
            after(() => email(saleNumber)) // runs after the response, inside Next
          } catch {
            void email(saleNumber) // outside a Next request (tests, scripts)
          }
        },
      })
      return { results }
    })),
}
