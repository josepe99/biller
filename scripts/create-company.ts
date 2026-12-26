/**
 * Signs up a new company (there is no self-service signup):
 *   npm run company:create -- "Store name" admin@store.com "Admin Name" "Lastname" [PLAN]
 * PLAN: EMPRENDEDOR (default), NEGOCIO or NEGOCIO_PRO.
 * The password is taken from COMPANY_ADMIN_PASSWORD, or generated and printed once.
 */
import { randomBytes } from 'node:crypto'
import { provisionCompany } from '../src/lib/services/company.service'
import type { PlanCode } from '../src/lib/plans/plans'
import { unscopedPrisma } from '../src/lib/prisma'

async function main() {
  const [name, email, adminName = 'Admin', lastname = '', plan] = process.argv.slice(2)
  if (!name || !email) throw new Error('Usage: npm run company:create -- "Store name" admin@store.com ["Name"] ["Lastname"] [PLAN]')
  const generated = !process.env.COMPANY_ADMIN_PASSWORD
  const password = process.env.COMPANY_ADMIN_PASSWORD ?? randomBytes(12).toString('base64url')
  const { companyId } = await provisionCompany({ name, plan: plan as PlanCode | undefined, admin: { email, name: adminName, lastname, password } })
  console.log(`Company "${name}" created (${companyId}). Administrator: ${email}`)
  if (generated) console.log(`Password (shown only now): ${password}`)
}

main()
  .catch((error) => {
    console.error(error.message ?? error)
    process.exitCode = 1
  })
  .finally(() => unscopedPrisma.$disconnect())
