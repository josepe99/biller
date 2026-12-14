import { Prisma } from '@prisma/client'

/** MongoDB aborts one of two transactions that touch the same document (P2034): the loser just retries. */
export const isWriteConflict = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2034'

export async function withWriteConflictRetry<T>(run: () => Promise<T>, attempts = 8): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await run()
    } catch (error) {
      if (!isWriteConflict(error) || i >= attempts) throw error
      await new Promise((r) => setTimeout(r, 15 * i + Math.random() * 40))
    }
  }
}
