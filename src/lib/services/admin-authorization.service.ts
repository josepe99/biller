import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'
import { CustomError } from '@/lib/error/custom-error'

/**
 * Admin-password authorization for sensitive POS operations (removing products from a sale).
 *
 * - Always required, even when the logged-in user is an admin.
 * - The password of ANY active admin is accepted; the matching admin is returned so the
 *   operation can be audited (`deletedById`).
 * - Repeated failures lock the requesting user out for a while. The counter lives in memory
 *   (one process); it resets on restart.
 */

const MAX_FAILURES = 5
const LOCK_MS = 5 * 60 * 1000
const failures = new Map<string, { count: number; lockedUntil: number }>()

export interface AuthorizingAdmin {
  id: string
  name: string
  lastname: string
}

export async function authorizeWithAdminPassword(
  requesterId: string,
  password: string
): Promise<AuthorizingAdmin> {
  const entry = failures.get(requesterId)
  if (entry && entry.lockedUntil > Date.now()) {
    throw new CustomError(
      'Demasiados intentos fallidos. Espera unos minutos e intenta de nuevo.',
      'ADMIN_AUTH_LOCKED'
    )
  }

  if (password) {
    const admins = await prisma.user.findMany({
      where: { role: 'ADMIN', deletedAt: null },
      select: { id: true, name: true, lastname: true, password: true },
    })
    for (const admin of admins) {
      if (await bcrypt.compare(password, admin.password)) {
        failures.delete(requesterId)
        return { id: admin.id, name: admin.name, lastname: admin.lastname }
      }
    }
  }

  const count = (entry?.count ?? 0) + 1
  failures.set(requesterId, {
    count: count >= MAX_FAILURES ? 0 : count,
    lockedUntil: count >= MAX_FAILURES ? Date.now() + LOCK_MS : 0,
  })
  throw new CustomError('Contraseña de administrador incorrecta.', 'ADMIN_AUTH_INVALID')
}
