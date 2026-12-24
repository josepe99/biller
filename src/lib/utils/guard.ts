import { cookies } from 'next/headers'
import { unscopedPrisma } from '@/lib/prisma'
import { CustomError } from '@/lib/error/custom-error'
import { PermissionController } from '@/lib/controllers/permission.controller'

/**
 * Single access check for everything reachable from the network (Server Actions, pages, API routes).
 * The caller is resolved from the session cookie only; ids sent by the client are never trusted.
 */

export interface Actor {
  id: string
  role: 'ADMIN' | 'MANAGER' | 'CASHIER'
}

export interface AuthorizedActor extends Actor {
  permissions: string[]
}

export const unauthenticated = () => new CustomError('Tu sesión venció. Volvé a iniciar sesión.', 'UNAUTHENTICATED')
export const forbidden = () => new CustomError('No tenés permisos para esta acción.', 'FORBIDDEN')

/** The logged-in user, or `null` when the session is missing, unknown, expired, closed or its user is deactivated. */
export async function getSessionUser(): Promise<Actor | null> {
  const sessionId = (await cookies()).get('sessionId')?.value
  if (!sessionId || !/^[0-9a-f]{24}$/i.test(sessionId)) return null
  const session = await unscopedPrisma.session.findUnique({
    where: { id: sessionId },
    select: { expiresAt: true, deletedAt: true, user: { select: { id: true, role: true, deletedAt: true } } },
  })
  if (!session || session.deletedAt || session.expiresAt < new Date() || session.user.deletedAt) return null
  return { id: session.user.id, role: session.user.role }
}

export async function requireUser(): Promise<Actor> {
  const user = await getSessionUser()
  if (!user) throw unauthenticated()
  return user
}

/** `resource:manage` implies every action on the resource. */
export function can(permissions: string[], permission: string): boolean {
  return permissions.includes(permission) || permissions.includes(`${permission.split(':')[0]}:manage`)
}

/** Requires a session holding at least one of `anyOf` (no arguments = any logged-in user). */
export async function requireAccess(...anyOf: string[]): Promise<AuthorizedActor> {
  const user = await requireUser()
  const permissions = await new PermissionController().getPermissionsByUserId(user.id)
  if (anyOf.length && !anyOf.some((p) => can(permissions, p))) throw forbidden()
  return { ...user, permissions }
}
