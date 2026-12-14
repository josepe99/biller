import { NextResponse } from 'next/server'
import { SyncHttpError } from './errors'

/** Largest body the sync API reads (a batch of 200 sales is far below this). */
export const MAX_BODY_BYTES = 5 * 1024 * 1024

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export const errorBody = (code: string, message: string) => ({ code, message })

/**
 * Runs a sync route: SyncHttpError becomes its HTTP status, anything unexpected a 500 (the edge
 * keeps its data and retries) without leaking internals.
 */
export async function handleSync(fn: () => Promise<unknown>): Promise<NextResponse> {
  try {
    return json(await fn())
  } catch (error) {
    if (error instanceof SyncHttpError) return json(errorBody(error.code, error.message), error.status)
    console.error('[sync] unexpected error:', error)
    return json(errorBody('INTERNAL', 'Error interno del servidor.'), 500)
  }
}

/** Reads and parses a JSON body, with a size limit. */
export async function readJson(request: Request): Promise<unknown> {
  const declared = Number(request.headers.get('content-length') ?? 0)
  if (declared > MAX_BODY_BYTES) throw new SyncHttpError(413, 'PAYLOAD_TOO_LARGE', 'El lote es demasiado grande.')
  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) throw new SyncHttpError(413, 'PAYLOAD_TOO_LARGE', 'El lote es demasiado grande.')
  try {
    return JSON.parse(text)
  } catch {
    throw new SyncHttpError(400, 'INVALID_JSON', 'El cuerpo no es JSON válido.')
  }
}

/** Fixed-window limiter in memory (one process). Enough to stop brute forcing the pairing code. */
const windows = new Map<string, { start: number; count: number }>()
export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()) {
  const w = windows.get(key)
  if (!w || now - w.start >= windowMs) {
    windows.set(key, { start: now, count: 1 })
    return
  }
  w.count += 1
  if (w.count > limit) throw new SyncHttpError(429, 'RATE_LIMITED', 'Demasiados intentos. Espera un momento.')
}
export const resetRateLimits = () => windows.clear()

export const clientIp = (request: Request) =>
  (request.headers.get('x-forwarded-for') ?? request.headers.get('x-real-ip') ?? 'unknown').split(',')[0].trim()
