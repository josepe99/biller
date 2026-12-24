import { getSessionUser } from '@/lib/utils/guard'

/** Id of the logged-in user, resolved on the server from the session cookie (never trusted from the client). */
export async function getCurrentUserId(): Promise<string | null> {
  return (await getSessionUser())?.id ?? null
}
