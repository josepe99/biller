import { useCallback, useEffect, useRef, useState } from 'react'
import { createDevice, DeviceRefused, type Device } from '@/lib/offline/device'
import { openDeviceDb, type DeviceDb, type Meta, type TillCustomer, type TillProduct } from '@/lib/offline/device-db'
import type { OpenRegister, RejectedCommand } from '@/lib/offline/store'

const SYNC_EVERY_MS = 30_000

export interface TillData extends Partial<Meta> {
  products: TillProduct[]
  customers: TillCustomer[]
  register: OpenRegister | null
  pending: number
  rejected: RejectedCommand[]
  numbersLeft: number
}

async function read(db: DeviceDb): Promise<TillData> {
  const [credentials, operator, blocked, business, products, customers, state] = await Promise.all([
    db.getMeta('credentials'), db.getMeta('operator'), db.getMeta('blocked'), db.getMeta('business'),
    db.products(), db.customers(),
    db.store.transaction(({ register, outbox, rejected, blocks }) => ({
      register,
      rejected,
      pending: outbox.length,
      numbersLeft: blocks.reduce((sum, block) => sum + block.toSeq - block.next + 1, 0),
    })),
  ])
  return { credentials, operator, blocked, business, products, customers, ...state }
}

/** One tab at a time talks to the server, so two open tabs do not repeat the work. */
const oneTabAtATime = <T,>(work: () => Promise<T>): Promise<T> =>
  navigator.locks ? (navigator.locks.request('biller-till-sync', work) as Promise<T>) : work()

/** What the device has, kept in sync with the cloud while there is a connection. */
export function useTill() {
  const opened = useRef<{ db: DeviceDb; device: Device } | null>(null)
  const [data, setData] = useState<TillData | null>(null)
  const [online, setOnline] = useState(false)
  /** the server answered with a refusal (not the same as being offline) */
  const [refusal, setRefusal] = useState<string | null>(null)
  const [fatal, setFatal] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (opened.current) setData(await read(opened.current.db))
  }, [])

  const sync = useCallback(async () => {
    const till = opened.current
    if (!till || !(await till.db.getMeta('credentials'))) return
    const status = await oneTabAtATime(() => till.device.sync())
    const refused = status.error instanceof DeviceRefused ? status.error : null
    setOnline(status.online || refused !== null)
    setRefusal(refused?.message ?? null)
    await refresh()
  }, [refresh])

  useEffect(() => {
    let closed = false
    const background = () => void sync().catch((error) => console.error('[till]', error))
    void (async () => {
      try {
        const db = await openDeviceDb()
        if (closed) return db.close()
        opened.current = { db, device: createDevice(db) }
        await refresh()
        background()
        // Ask the browser not to delete unsent sales when it runs out of space
        void navigator.storage?.persist?.()
      } catch (error) {
        console.error('[till]', error)
        setFatal('Este navegador no permite guardar datos. Usa Chrome, Edge o Safari actualizado y fuera del modo privado.')
      }
    })()
    const timer = setInterval(background, SYNC_EVERY_MS)
    const wentOffline = () => setOnline(false)
    window.addEventListener('online', background)
    window.addEventListener('offline', wentOffline)
    return () => {
      closed = true
      clearInterval(timer)
      window.removeEventListener('online', background)
      window.removeEventListener('offline', wentOffline)
      opened.current?.db.close()
      opened.current = null
    }
  }, [refresh, sync])

  /** Runs a till operation, shows its result and sends it without making the cashier wait. */
  const act = useCallback(
    async <T,>(work: (till: { db: DeviceDb; device: Device }) => Promise<T>): Promise<T> => {
      if (!opened.current) throw new Error('The till is not ready')
      const result = await work(opened.current)
      await refresh()
      void sync().catch((error) => console.error('[till]', error))
      return result
    },
    [refresh, sync],
  )

  return { data, online, refusal, fatal, act, sync }
}

export type Act = ReturnType<typeof useTill>['act']
