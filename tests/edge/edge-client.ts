/**
 * Talks to a running biller-edge built with the `test-support` feature: a fetch that keeps the session cookie
 * (Node's fetch has no cookie jar) and helpers for the /__test endpoints.
 */
export const EDGE_URL = process.env.EDGE_URL ?? ''

export function requireEdge(): string {
  if (!EDGE_URL) throw new Error('EDGE_URL is not set. Start the edge (scripts/edge-test-server.sh) and run `npm run test:edge`.')
  return EDGE_URL.replace(/\/$/, '')
}

/** fetch with its own cookie jar (one per logged-in cashier). */
export function cookieFetch(): typeof fetch {
  let cookie = ''
  return (async (input: any, init: any = {}) => {
    const res = await fetch(input, { ...init, headers: { ...(init.headers ?? {}), ...(cookie ? { cookie } : {}) } })
    const set = res.headers.get('set-cookie')
    if (set) {
      const pair = set.split(';')[0]
      cookie = pair.endsWith('=') ? '' : pair
    }
    return res
  }) as typeof fetch
}

export async function testPost<T>(path: string, body: unknown = {}): Promise<T> {
  const res = await fetch(requireEdge() + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (!res.ok) throw new Error(`${path} -> ${res.status} ${await res.text()}`)
  return (await res.json()) as T
}

export async function testGet<T>(path: string): Promise<T> {
  const res = await fetch(requireEdge() + path)
  if (!res.ok) throw new Error(`${path} -> ${res.status} ${await res.text()}`)
  return (await res.json()) as T
}