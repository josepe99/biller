import { syncApi } from '@/lib/sync/api'

// Sync API for the offline till (see docs/pwa-offline.md). Logic lives in src/lib/sync/api.ts.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export const POST = (request: Request) => syncApi.operator(request)
