/**
 * One-off move of an existing single-company database to multi-company:
 *   npm run db:migrate:multi-company -- "Store name"   (then: npm run db:push)
 * Every record without a company goes to the oldest company (created if there is none).
 */
import { PrismaClient } from '@prisma/client'
import { adoptOrphanRecords, ensureFirstCompany } from '../src/lib/company/backfill'

const prisma = new PrismaClient()

async function main() {
  const companyId = await ensureFirstCompany(prisma, process.argv[2] ?? 'Mi comercio')
  const adopted = await adoptOrphanRecords(prisma, companyId)
  console.log(`Company ${companyId}. Records moved:`, adopted)
  console.log('Now run `npm run db:push` to create the per-company indexes.')
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
