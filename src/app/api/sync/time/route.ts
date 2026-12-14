import { syncApi } from '@/lib/sync/api'

// Sync API for the local edge server (see docs/offline/02-sync-protocol.md). Logic lives in src/lib/sync/api.ts.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export const GET = (request: Request) => syncApi.time(request)
