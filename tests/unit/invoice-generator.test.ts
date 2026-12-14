import { describe, expect, it } from 'vitest'
import { generateInvoiceNumber, isValidInvoiceNumber, parseInvoiceNumber } from '@/lib/utils/invoice-generator'

describe('generateInvoiceNumber', () => {
  // NOTE: it prints `sequence + 1` (the sequence stored on the checkout is the LAST USED one).
  it('prints the next number after the given sequence', () => {
    expect(generateInvoiceNumber({ sequence: 0 })).toBe('001-001-0000001')
    expect(generateInvoiceNumber({ sequence: 11 })).toBe('001-001-0000012')
    expect(generateInvoiceNumber({ sequence: 9_999_998 })).toBe('001-001-9999999')
  })

  it('pads prefix and middle to 3 digits and defaults them to 001', () => {
    expect(generateInvoiceNumber({ prefix: '1', middle: '22', sequence: 4 })).toBe('001-022-0000005')
    expect(generateInvoiceNumber({ prefix: '', middle: '', sequence: 4 })).toBe('001-001-0000005')
  })
})

describe('parseInvoiceNumber / isValidInvoiceNumber', () => {
  it('round-trips a valid number', () => {
    expect(parseInvoiceNumber('001-002-0000012')).toEqual({ prefix: '001', middle: '002', sequence: 12 })
    expect(isValidInvoiceNumber('001-002-0000012')).toBe(true)
  })

  it.each(['', '1-1-1', '001-001-000001', '001-001-00000012', 'abc-001-0000001', '001001-0000001', 'DRAFT-1'])(
    'rejects %j',
    (value) => {
      expect(isValidInvoiceNumber(value)).toBe(false)
      expect(parseInvoiceNumber(value)).toBeNull()
    },
  )
})
