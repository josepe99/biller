/**
 * MCP endpoint for AI clients (read-only). Authenticated by a personal key, not by the session
 * cookie, so it cannot be a Server Action.
 */
import { authenticate } from '@/lib/mcp/tokens'
import { handleMessage, rpcError, type RpcMessage } from '@/lib/mcp/server'

export const dynamic = 'force-dynamic'

/** A browser page of another site must not be able to talk to the endpoint (DNS rebinding). */
function fromAnotherSite(request: Request): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return false
  const host = request.headers.get('host') ?? new URL(request.url).host
  try {
    return new URL(origin).host !== host
  } catch {
    return true
  }
}

export async function POST(request: Request): Promise<Response> {
  if (fromAnotherSite(request)) return new Response(null, { status: 403 })
  const caller = await authenticate(request.headers.get('authorization'))
  if (typeof caller === 'number') {
    return new Response(null, { status: caller, headers: caller === 401 ? { 'WWW-Authenticate': 'Bearer' } : {} })
  }

  let message: RpcMessage
  try {
    message = await request.json()
  } catch {
    return Response.json(rpcError(null, -32700, 'Parse error'), { status: 400 })
  }
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return Response.json(rpcError(null, -32600, 'Invalid request'), { status: 400 })
  }

  const answer = await handleMessage(caller, message)
  return answer ? Response.json(answer) : new Response(null, { status: 202 })
}

/** No server-initiated stream. */
export async function GET(): Promise<Response> {
  return new Response(null, { status: 405, headers: { Allow: 'POST' } })
}
