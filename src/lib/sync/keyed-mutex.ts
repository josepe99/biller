/**
 * Runs async jobs one at a time PER KEY inside this process (e.g. all reservations of one checkout).
 * MongoDB transactions that touch the same document abort each other; queueing the ones that start in
 * the same process avoids most of those conflicts. Across processes the write-conflict retry is the net.
 */
const tails = new Map<string, Promise<unknown>>()

export function runExclusive<T>(key: string, job: () => Promise<T>): Promise<T> {
  const previous = tails.get(key) ?? Promise.resolve()
  const result = previous.then(job, job)
  const tail = result.catch(() => undefined)
  tails.set(key, tail)
  // Do not leak a key forever: forget it when it is the last job queued
  tail.then(() => {
    if (tails.get(key) === tail) tails.delete(key)
  })
  return result
}
