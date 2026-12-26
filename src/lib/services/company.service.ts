import { prisma, unscopedPrisma } from '@/lib/prisma'
import { runAsCompany } from '@/lib/tenant/context'
import { DEFAULT_ROLES } from '@/lib/company/role-defaults'
import { permissions } from '@/lib/constants/permissions'
import {
  DEFAULT_INVOICE_HTML,
  DEFAULT_INVOICE_TEXT,
  INVOICE_TEMPLATE_NAME,
} from '@/lib/constants/email-templates'
import { hashPassword } from '@/lib/utils/auth'
import { CustomError } from '@/lib/error/custom-error'
import { DEFAULT_PLANS, PLAN_CODES, type PlanCode } from '@/lib/plans/plans'

export interface NewCompany {
  name: string
  /** Defaults to the smallest plan */
  plan?: PlanCode
  admin: { email: string; name: string; lastname: string; password: string }
}

/** Creates a company ready to use: default roles, its administrator, a checkout and the invoice email. */
export async function provisionCompany(input: NewCompany): Promise<{ companyId: string; adminId: string }> {
  const name = input.name.trim()
  const email = input.admin.email.trim().toLowerCase()
  if (!name || !email || !input.admin.password) {
    throw new CustomError('Nombre, correo y contraseña son obligatorios.', 'COMPANY_DATA_REQUIRED')
  }
  if (await unscopedPrisma.user.findUnique({ where: { email }, select: { id: true } })) {
    throw new CustomError('Ya existe un usuario con ese correo.', 'EMAIL_TAKEN')
  }
  const planCode = input.plan ?? 'EMPRENDEDOR'
  if (!PLAN_CODES.includes(planCode)) {
    throw new CustomError(`Plan inválido. Opciones: ${PLAN_CODES.join(', ')}`, 'UNKNOWN_PLAN')
  }
  const password = await hashPassword(input.admin.password)

  // The permission catalog is shared by every company
  for (const permission of permissions) {
    await unscopedPrisma.permission.upsert({
      where: { resource_action: { resource: permission.resource, action: permission.action } },
      update: {},
      create: {
        name: permission.name,
        description: permission.description,
        resource: permission.resource,
        action: permission.action,
        deletedAt: null,
      },
    })
  }
  const catalog = await unscopedPrisma.permission.findMany({ where: { deletedAt: null } })

  const { id: companyId } = await unscopedPrisma.company.create({
    data: {
      name,
      planCode,
      nextChargeGs:
        (await unscopedPrisma.plan.findFirst({ where: { code: planCode } }))?.priceGs ??
        DEFAULT_PLANS.find((p) => p.code === planCode)!.priceGs,
    },
    select: { id: true },
  })
  return runAsCompany(companyId, async () => {
    const roles: Record<string, string> = {}
    for (const role of DEFAULT_ROLES) {
      const created = await prisma.role.create({
        data: { name: role.name, description: role.description, deletedAt: null },
      })
      roles[role.name] = created.id
      for (const permission of catalog.filter(role.allows)) {
        await prisma.rolePermission.create({
          data: { roleId: created.id, permissionId: permission.id, deletedAt: null },
        })
      }
    }
    const admin = await prisma.user.create({
      data: {
        email,
        name: input.admin.name,
        lastname: input.admin.lastname,
        password,
        role: 'ADMIN',
        deletedAt: null,
      },
    })
    await prisma.userRoleAssignment.create({ data: { userId: admin.id, roleId: roles.Admin, deletedAt: null } })
    await prisma.checkout.create({
      data: { name: 'Caja 1', isPrincipal: true, invoiceSequence: 0, deletedAt: null },
    })
    await prisma.emailTemplate.create({
      data: {
        name: INVOICE_TEMPLATE_NAME,
        html: DEFAULT_INVOICE_HTML,
        text: DEFAULT_INVOICE_TEXT,
        to: [],
        deletedAt: null,
      },
    })
    return { companyId, adminId: admin.id }
  })
}
