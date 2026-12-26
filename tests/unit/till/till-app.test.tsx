// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { TillApp } from '@/components/features/till/till-app'
import { openDeviceDb, type DeviceDb } from '@/lib/offline/device-db'

const CHECKOUT = { id: 'c'.repeat(24), name: 'Caja 1' }
let db: DeviceDb

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch') })
  db = await openDeviceDb()
  await db.reset()
  localStorage.clear()
  await db.setMeta('credentials', { edgeId: 'e', apiKey: 'k', checkout: CHECKOUT })
  await db.setMeta('operator', { id: 'u'.repeat(24), name: 'Ana' })
  const row = { id: 'p1', name: 'Yerba', barcode: '789', price: 11_000, iva: 10, discount: 0, unity: 'u' }
  await db.applyPage({ entity: 'products', cursor: 'x', put: [{ store: 'products', row }], remove: [] })
  await db.store.transaction((state) => {
    state.blocks = [{ checkoutId: CHECKOUT.id, prefix: '001', middle: '001', toSeq: 2, next: 1 }]
  })
})
afterEach(() => { cleanup(); db.close(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const queue = () => db.store.transaction((state) => state.outbox)

describe('the till without internet', () => {
  it('opens, sells giving change, and closes with the money counted', async () => {
    const user = userEvent.setup()
    render(<TillApp />, { wrapper: TooltipProvider })
    await user.type(await screen.findByLabelText(/Efectivo con el que empieza/), '50000')
    await user.click(screen.getByRole('button', { name: 'Abrir caja' }))

    await user.type(await screen.findByLabelText('Buscar producto'), '789{Enter}')
    await user.click(screen.getByRole('button', { name: 'Agregar uno de Yerba' }))
    await user.click(screen.getByRole('button', { name: /Cobrar Gs 22.000/ }))
    await user.type(screen.getByLabelText(/Recibido/), '30000')
    await user.type(screen.getByLabelText(/RUC/), '80000001-1')
    await user.type(screen.getByLabelText(/cliente nuevo/), 'Kiosco')
    await user.click(screen.getByRole('button', { name: 'Confirmar venta' }))

    // The change is also shown while charging: only the receipt means the sale was saved
    expect(await screen.findByTestId('receipt')).toHaveTextContent('001-001-0000001')
    expect(screen.getByText('Vuelto Gs 8.000')).toBeInTheDocument()
    expect(screen.getByTestId('connection')).toHaveTextContent('Sin internet · 3 por enviar')

    await user.click(screen.getByRole('button', { name: 'Nueva venta' }))
    await user.click(screen.getByRole('button', { name: 'Cerrar caja' }))
    expect(screen.getByText(/Debería haber Gs 72.000/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Efectivo'), '71000')
    expect(screen.getByText(/faltan Gs 1.000/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cerrar caja' }))

    await screen.findByLabelText(/Efectivo con el que empieza/)
    const commands = await queue()
    expect(commands.map((command) => command.type)).toEqual(['cashRegister.open', 'customer.upsert', 'sale.complete', 'cashRegister.close'])
    expect(commands[2].payload).toMatchObject({ payments: [{ method: 'CASH', amount: 22_000 }], customerRef: { clientId: commands[1].payload.clientId } })
    expect(commands[3].payload.finalAmounts).toEqual({ cash: 71_000 })
  })

  it('keeps the sale being made when the app is closed by accident', async () => {
    const user = userEvent.setup()
    await db.store.transaction((state) => { state.register = { ref: { clientId: 'r' }, openedAt: '', initialCash: 0, sales: [] } })
    const first = render(<TillApp />, { wrapper: TooltipProvider })
    await user.type(await screen.findByLabelText('Buscar producto'), '789{Enter}')
    first.unmount()
    render(<TillApp />, { wrapper: TooltipProvider })
    expect(await screen.findByRole('button', { name: /Cobrar Gs 11.000/ })).toBeEnabled()
  })

  it('does not sell on a device that lost its permission', async () => {
    await db.setMeta('blocked', true)
    render(<TillApp />, { wrapper: TooltipProvider })
    expect(await screen.findByText('Este equipo ya no está autorizado')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Abrir caja' })).toBeNull())
  })
})
