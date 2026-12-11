import { cookies } from 'next/headers'
import { SessionController } from '@/lib/controllers/session.controller'

/** Id of the logged-in user, resolved on the server from the session cookie (never trusted from the client). */
export async function getCurrentUserId(): Promise<string | null> {
  const sessionId = (await cookies()).get('sessionId')?.value
  if (!sessionId) return null
  try {
    const session = await new SessionController().getById(sessionId)
    return session?.userId ?? null
  } catch {
    return null
  }
}
