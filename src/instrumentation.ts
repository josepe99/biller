/**
 * Runs once when the Next.js server starts. Schedules the inactivity sweep
 * (auto-close idle cash registers + expire idle sessions) every minute.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return

  const g = globalThis as unknown as { __inactivitySweep?: NodeJS.Timeout }
  if (g.__inactivitySweep) return // avoid duplicates on dev HMR

  const { sweepInactivity } = await import('@/lib/services/inactivity.service')

  let running = false
  g.__inactivitySweep = setInterval(async () => {
    if (running) return
    running = true
    try {
      await sweepInactivity()
    } catch (error) {
      console.error('[inactivity] sweep failed:', error)
    } finally {
      running = false
    }
  }, 60_000)
  g.__inactivitySweep.unref?.()
}
