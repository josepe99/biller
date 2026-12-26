/** Stateless MCP over HTTP: one JSON-RPC message per request, answered with JSON. */
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { runAsCompany } from '@/lib/tenant/context'
import type { McpCaller } from './tokens'
import { TOOLS } from './tools'

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26']
const MAX_LOGGED_ARGUMENTS = 1000

export interface RpcMessage {
  jsonrpc?: string
  id?: string | number | null
  method?: string
  params?: Record<string, any>
}

const ok = (id: RpcMessage['id'], result: unknown) => ({ jsonrpc: '2.0', id, result })
export const rpcError = (id: RpcMessage['id'], code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } })

/** The answer to one request, or null for a notification. */
export async function handleMessage(caller: McpCaller, message: RpcMessage) {
  const { id, method, params = {} } = message
  if (id === undefined || id === null) return null

  switch (method) {
    case 'initialize':
      return ok(id, {
        protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'biller', version: '1.0.0' },
      })
    case 'ping':
      return ok(id, {})
    case 'tools/list':
      return ok(id, {
        tools: Object.entries(TOOLS).map(([name, { description, inputSchema }]) => ({
          name,
          description,
          inputSchema,
          annotations: { readOnlyHint: true, openWorldHint: false },
        })),
      })
    case 'tools/call':
      if (!Object.hasOwn(TOOLS, params.name)) return rpcError(id, -32602, 'Unknown tool')
      return ok(id, await callTool(caller, params.name, params.arguments ?? {}))
    default:
      return rpcError(id, -32601, 'Method not found')
  }
}

/** Runs a tool inside the caller's company and records the query, whatever its outcome. */
async function callTool(caller: McpCaller, tool: string, args: Record<string, unknown>) {
  return runAsCompany(caller.companyId, async () => {
    let text: string
    let failed = false
    try {
      text = JSON.stringify(await TOOLS[tool].run(args))
    } catch (error) {
      failed = true
      if (error instanceof z.ZodError) {
        text = error.issues.map((issue) => issue.message).join('. ')
      } else {
        console.error(`[mcp] ${tool} failed:`, error)
        text = 'The query failed.'
      }
    }
    const logged = JSON.stringify(args).length > MAX_LOGGED_ARGUMENTS ? { truncated: true } : args
    await prisma.mcpQueryLog.create({
      data: { tokenId: caller.tokenId, userId: caller.userId, tool, arguments: logged as Prisma.InputJsonObject, ok: !failed },
    })
    return { content: [{ type: 'text', text }], isError: failed }
  })
}
