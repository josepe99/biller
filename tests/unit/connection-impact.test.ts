import { describe, expect, it } from 'vitest'
import { describeConnectionImpact, type ConnectionLike } from '@/lib/utils/connection-impact'

const conn = (over: Partial<ConnectionLike> & { id: string }): ConnectionLike => ({
  type: 'EMAIL',
  name: over.id,
  status: 'ACTIVE',
  isDefault: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  ...over,
})

describe('describeConnectionImpact', () => {
  it('says nothing for a non-default connection while another one stays active', () => {
    const a = conn({ id: 'a', isDefault: true })
    const b = conn({ id: 'b', createdAt: '2026-02-01T00:00:00.000Z' })
    expect(describeConnectionImpact(b, [a, b])).toEqual({ messages: [], severe: false, successor: null })
  })

  it('names the next default: the oldest ACTIVE connection of the same type', () => {
    const a = conn({ id: 'a', isDefault: true, createdAt: '2026-01-01T00:00:00.000Z' })
    const c = conn({ id: 'c', createdAt: '2026-03-01T00:00:00.000Z' })
    const b = conn({ id: 'b', createdAt: '2026-02-01T00:00:00.000Z' })
    const inactive = conn({ id: 'z', status: 'INACTIVE', createdAt: '2025-01-01T00:00:00.000Z' })
    const impact = describeConnectionImpact(a, [a, c, b, inactive])
    expect(impact.successor?.id).toBe('b')
    expect(impact.severe).toBe(false)
    expect(impact.messages[0]).toContain('«b»')
  })

  it('ignores other types when looking for a successor', () => {
    const email = conn({ id: 'e', isDefault: true })
    const pos = conn({ id: 'p', type: 'POS', isDefault: true })
    const impact = describeConnectionImpact(email, [email, pos])
    expect(impact.severe).toBe(true)
    expect(impact.successor).toBeNull()
  })

  it('is severe and explains the consequence when it is the last active one', () => {
    const only = conn({ id: 'p', type: 'PRINTER', isDefault: true })
    const impact = describeConnectionImpact(only, [only])
    expect(impact.severe).toBe(true)
    expect(impact.messages.join(' ')).toContain('Impresora')
    expect(impact.messages.join(' ')).toContain('No se podrá imprimir')
  })

  it('does not warn about an already inactive connection', () => {
    const off = conn({ id: 'o', status: 'INACTIVE' })
    expect(describeConnectionImpact(off, [off]).messages).toEqual([])
  })
})
