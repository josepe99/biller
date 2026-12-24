import { redirect } from 'next/navigation'
import { CustomError } from '@/lib/error/custom-error'
import { requireAccess } from '@/lib/utils/guard'

/** `requireAccess` for server pages: sends the visitor away instead of throwing. */
export async function requirePageAccess(...anyOf: string[]) {
  try {
    return await requireAccess(...anyOf)
  } catch (error) {
    if (error instanceof CustomError && error.code === 'UNAUTHENTICATED') redirect('/login')
    if (error instanceof CustomError && error.code === 'FORBIDDEN') redirect('/unauthorized')
    throw error
  }
}
