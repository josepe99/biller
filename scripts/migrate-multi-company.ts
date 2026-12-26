/**
 * One-off move of an existing single-company database to multi-company:
 *   npm run db:migrate:multi-company -- "Store name"
 * Every record without a company goes to the oldest company (created if there is none).
 * `npm run db:upgrade` runs this and then updates the indexes.
 */
import { PrismaClient } from '@prisma/client'
import { moveToMultiCompany, upgradeAccounting } from '../src/lib/company/backfill'
import { ensurePlans } from '../src/lib/plans/ensure-plans'
import { listCharges } from '../src/lib/plans/billing'

const prisma = new PrismaClient()

async function main() {
  await ensurePlans(prisma)
  const { companyId, adopted } = await moveToMultiCompany(prisma, process.argv[2] ?? 'Mi comercio')
  await listCharges(prisma) // fills in the amount to collect
  await upgradeAccounting(prisma)
  if (!companyId) return console.log('Nothing to move: every record already has a company.')
  console.log(`Company ${companyId}. Records moved:`, adopted)
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
