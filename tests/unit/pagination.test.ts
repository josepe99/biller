import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  buildPage,
  normalizePagination,
  parsePositiveInt,
} from '@/lib/utils/pagination'

describe('normalizePagination', () => {
  it('defaults to page 1 and the default page size', () => {
    expect(normalizePagination()).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE, skip: 0, take: DEFAULT_PAGE_SIZE })
  })

  it('computes skip/take and clamps the page size', () => {
    expect(normalizePagination({ page: 3, pageSize: 10 })).toEqual({ page: 3, pageSize: 10, skip: 20, take: 10 })
    expect(normalizePagination({ pageSize: 100_000 }).pageSize).toBe(MAX_PAGE_SIZE)
  })

  it.each([0, -4, NaN, Infinity, 'x' as any, null as any])('falls back for invalid values (%s)', (bad) => {
    const n = normalizePagination({ page: bad, pageSize: bad })
    expect(n.page).toBe(1)
    expect(n.pageSize).toBe(DEFAULT_PAGE_SIZE)
  })

  it('floors fractional values and honours a custom default size', () => {
    expect(normalizePagination({ page: 2.9, pageSize: 7.9 })).toMatchObject({ page: 2, pageSize: 7 })
    expect(normalizePagination({}, 25).pageSize).toBe(25)
  })
})

describe('buildPage', () => {
  it('computes totalPages (at least 1)', () => {
    expect(buildPage([], 0, 1, 20).totalPages).toBe(1)
    expect(buildPage([1], 41, 1, 20).totalPages).toBe(3)
    expect(buildPage([1], 40, 1, 20).totalPages).toBe(2)
  })
})

describe('parsePositiveInt', () => {
  it('reads the first value of a query param', () => {
    expect(parsePositiveInt('5')).toBe(5)
    expect(parsePositiveInt(['7', '9'])).toBe(7)
  })
  it.each([undefined, '', '0', '-1', 'abc'])('returns undefined for %j', (v) => {
    expect(parsePositiveInt(v as any)).toBeUndefined()
  })
})
