/**
 * Throw-away MongoDB database per test file.
 *
 * IMPORTANT: import this module BEFORE anything that imports `@/lib/prisma`, because the Prisma
 * client reads DATABASE_URL when it is created:
 *
 *   import { testDb } from '../helpers/test-db'      // first import
 *   import { prisma } from '@/lib/prisma'
 *   beforeAll(() => testDb.setup()); afterAll(() => testDb.teardown())
 *
 * The real development database (`pos-system`) is never touched: the name is always `biller_test_*`.
 * Mongo must run as a replica set (transactions). Default host: localhost:27017 (compose with
 * MONGO_PORT=27017). Override with TEST_MONGO_HOST (e.g. `mongo:27017` inside the app container).
 */
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'

const host = process.env.TEST_MONGO_HOST ?? 'localhost:27017'
const dbName = `biller_test_${randomUUID().replace(/-/g, '').slice(0, 10)}`
// maxPoolSize: every test file has its own Prisma client; the default pool (cpus*2+1) per file
// exhausted the file descriptors of the Mongo container ("Too many open files") and crashed it.
const url = `mongodb://${host}/${dbName}?replicaSet=rs0&directConnection=true&maxPoolSize=4`

process.env.DATABASE_URL = url

if (!dbName.startsWith('biller_test_')) throw new Error('refusing to run against a non-test database')

export const testDb = {
  name: dbName,
  url,
  /** Creates collections and indexes (unique constraints!) from prisma/schema.prisma. */
  async setup() {
    // Run the Prisma CLI with the current Node (no shell, same on Windows / Linux / Docker)
    const prismaCli = createRequire(import.meta.url).resolve('prisma/build/index.js')
    execFileSync(process.execPath, [prismaCli, 'db', 'push', '--skip-generate', '--accept-data-loss'], {
      env: { ...process.env, DATABASE_URL: url },
      stdio: 'pipe',
    })
    // Every test works inside one default company unless it says otherwise
    const { unscopedPrisma } = await import('@/lib/prisma')
    const { setFallbackCompany } = await import('@/lib/tenant/context')
    const company = await unscopedPrisma.company.create({ data: { name: 'Test company', planCode: 'NEGOCIO_PRO' } })
    setFallbackCompany(company.id)
  },
  /** Drops the database and disconnects. */
  async teardown() {
    const { unscopedPrisma: prisma } = await import('@/lib/prisma')
    try {
      await prisma.$runCommandRaw({ dropDatabase: 1 })
    } finally {
      await prisma.$disconnect()
    }
  },
}
