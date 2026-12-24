#!/usr/bin/env node
/**
 * Smoke test of the running cloud app: creates a temporary admin session straight in the dev database
 * (the middleware only checks that the `sessionId` cookie exists, the server validates it), requests the
 * main pages and deletes the session. Fails when a page is not 200 or renders the Next.js error page.
 *
 *   node scripts/smoke-pages.mjs [baseUrl]        (default http://localhost:3000)
 *
 * Needs the dev stack running with Mongo on localhost:27017 (see docs/offline/DECISIONS.md).
 */
import { createRequire } from 'node:module'

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
const require = createRequire(import.meta.url)
const { PrismaClient } = require('@prisma/client')

const databaseUrl =
  process.env.DATABASE_URL_HOST ?? 'mongodb://localhost:27017/pos-system?replicaSet=rs0&directConnection=true'
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } })

const PAGES = [
  ['/', 'billing (POS)'],
  ['/history', 'sales history'],
  ['/customers', 'customers'],
  ['/stock', 'inventory'],
  ['/cash-registers', 'cash registers'],
  ['/admin', 'admin home'],
  ['/admin/users', 'users'],
  ['/admin/roles', 'roles'],
  ['/admin/categories', 'categories'],
  ['/admin/settings', 'settings'],
  ['/admin/checkouts', 'checkouts'],
  ['/admin/edge-nodes', 'edge nodes'],
  ['/admin/credit-notes', 'credit notes'],
  ['/admin/reports', 'reports'],
]

let sessionId = null
let failures = 0
try {
  const admin = await prisma.user.findFirst({ where: { email: 'admin@pos.com', deletedAt: null } })
  if (!admin) throw new Error('admin@pos.com not found: run the dev seed first')
  const now = new Date()
  const session = await prisma.session.create({
    data: {
      userId: admin.id,
      companyId: admin.companyId, // the session decides which company the pages show
      loggedAt: now,
      lastActivityAt: now,
      refreshBefore: new Date(now.getTime() + 5 * 864e5),
      expiresAt: new Date(now.getTime() + 36e5),
      userAgent: 'smoke-pages',
      deletedAt: null,
    },
  })
  sessionId = session.id

  for (const [path, label] of PAGES) {
    const started = Date.now()
    let status = 0
    let problem = ''
    try {
      const res = await fetch(base + path, { headers: { cookie: `sessionId=${sessionId}` }, redirect: 'manual' })
      status = res.status
      const html = await res.text()
      if (status !== 200) problem = `status ${status}`
      else if (/Application error|Unhandled Runtime Error|Internal Server Error/i.test(html)) problem = 'error page rendered'
      else if (path === '/' && !/Cobrar|caja/i.test(html)) problem = 'billing page has no POS content'
    } catch (error) {
      problem = String(error)
    }
    const ok = !problem
    if (!ok) failures++
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${path.padEnd(22)} ${label.padEnd(16)} ${status} ${Date.now() - started}ms ${problem}`)
  }

  // Sync API: reachable without a session (it has its own auth) and refuses an anonymous caller.
  for (const p of ['/api/sync/time', '/api/sync/pull?entity=products']) {
    const res = await fetch(base + p, { redirect: 'manual' })
    const ok = res.status === 401
    if (!ok) failures++
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${p.padEnd(32)} sync api       ${res.status} (expected 401)`)
  }
} finally {
  if (sessionId) await prisma.session.delete({ where: { id: sessionId } }).catch(() => {})
  await prisma.$disconnect()
}

if (failures) {
  console.error(`\n${failures} page(s) failed`)
  process.exit(1)
}
console.log('\nall pages OK')
