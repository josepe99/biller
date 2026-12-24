import { UserRole } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { can, forbidden, type AuthorizedActor } from '@/lib/utils/guard'

/** Nobody can hand out more power than they hold. */

/** Only an administrator may create, promote or touch another administrator. */
export async function assertCanManageUser(actor: AuthorizedActor, targetId?: string, newRole?: UserRole) {
  if (actor.role === UserRole.ADMIN) return
  if (newRole === UserRole.ADMIN) throw forbidden()
  if (!targetId) return
  const target = await prisma.user.findUnique({ where: { id: targetId }, select: { role: true } })
  if (target?.role === UserRole.ADMIN) throw forbidden()
}

/** A role can only receive permissions its author already has. */
export async function assertCanGrant(actor: AuthorizedActor, permissionIds: string[] = []) {
  if (!permissionIds.length) return
  const wanted = await prisma.permission.findMany({ where: { id: { in: permissionIds } }, select: { name: true } })
  if (wanted.some((p) => !can(actor.permissions, p.name))) throw forbidden()
}
