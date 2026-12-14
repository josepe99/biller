import { describe, expect, it } from 'vitest'
import { runExclusive } from '@/lib/sync/keyed-mutex'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('runExclusive', () => {
  it('runs jobs of the same key one at a time, in order', async () => {
    const log: string[] = []
    const job = (name: string, ms: number) => async () => {
      log.push(`start ${name}`)
      await sleep(ms)
      log.push(`end ${name}`)
      return name
    }
    const results = await Promise.all([
      runExclusive('k', job('a', 20)),
      runExclusive('k', job('b', 1)),
      runExclusive('k', job('c', 1)),
    ])
    expect(results).toEqual(['a', 'b', 'c'])
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c'])
  })

  it('does not block different keys', async () => {
    const log: string[] = []
    await Promise.all([
      runExclusive('x', async () => { await sleep(30); log.push('x') }),
      runExclusive('y', async () => { log.push('y') }),
    ])
    expect(log).toEqual(['y', 'x'])
  })

  it('a failing job does not stop the queue and its error reaches only its caller', async () => {
    const failing = runExclusive('f', async () => { throw new Error('boom') })
    const next = runExclusive('f', async () => 'still runs')
    await expect(failing).rejects.toThrow('boom')
    await expect(next).resolves.toBe('still runs')
  })
})
