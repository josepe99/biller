import { cookies } from 'next/headers'
import { PermissionController } from '@/lib/controllers/permission.controller'
import { getSessionUser } from '@/lib/utils/guard'

/**
 * Permissions of the logged-in user, resolved on the SERVER from the session cookie.
 * Lets pages render their data (and permission-dependent UI) in the initial HTML instead of
 * waiting for the browser to hydrate localStorage and fetch again.
 */
export async function getServerSessionId(): Promise<string | null> {
  return (await cookies()).get('sessionId')?.value ?? null
}

/**
 * Permissions of the logged-in user, or `null` when there is no valid session
 * (missing cookie, or a stale cookie pointing to an expired/deleted session).
 */
export async function getServerPermissionsOrNull(): Promise<string[] | null> {
  const user = await getSessionUser()
  if (!user) return null
  try {
    return await new PermissionController().getPermissionsByUserId(user.id)
  } catch (error) {
    console.error('Error resolving permissions:', error)
    return []
  }
}

export async function getServerPermissions(): Promise<string[]> {
  return (await getServerPermissionsOrNull()) ?? []
}

export interface ResourceAccess {
  manage: boolean
  create: boolean
  read: boolean
  update: boolean
  delete: boolean
}

/** `resource:manage` implies every action (same rule the client pages already use). */
export function accessFor(permissions: string[], resource: string): ResourceAccess {
  const has = (action: string) => permissions.includes(`${resource}:${action}`)
  const manage = has('manage')
  return {
    manage,
    create: manage || has('create'),
    read: manage || has('read'),
    update: manage || has('update'),
    delete: manage || has('delete'),
  }
}
