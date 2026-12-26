/**
 * What to collect from each company:
 *   npm run billing                     lists plan, users and amount of the next payment
 *   npm run billing -- paid <companyId> after collecting, keeps only the extra users still in use
 */
import { PrismaClient } from '@prisma/client'
import { listCharges, markPaid } from '../src/lib/plans/billing'
import { formatParaguayanCurrency } from '../src/lib/utils'

const prisma = new PrismaClient()

async function main() {
  const [command, companyId] = process.argv.slice(2)
  if (command === 'paid') {
    if (!companyId) throw new Error('Usage: npm run billing -- paid <companyId>')
    console.log(`Paid. Next payment: ${formatParaguayanCurrency(await markPaid(prisma, companyId))}`)
    return
  }
  const rows = await listCharges(prisma)
  console.table(rows.map((row) => ({
    ...row,
    overageDueGs: formatParaguayanCurrency(row.overageDueGs),
    nextChargeGs: formatParaguayanCurrency(row.nextChargeGs),
  })))
}

main()
  .catch((error) => {
    console.error(error.message ?? error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
