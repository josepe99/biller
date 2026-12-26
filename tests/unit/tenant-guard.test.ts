/**
 * The company filter lives in one place (`prisma` from '@/lib/prisma'). This fails when code goes
 * around it: its own PrismaClient, the unfiltered client, raw commands or a fallback company.
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const src = path.resolve(__dirname, '../../src')
const files = (readdirSync(src, { recursive: true }) as string[])
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => /\.tsx?$/.test(file))

/** Files using `pattern`, other than the ones allowed to (each for a reason). */
const offenders = (pattern: RegExp, allowed: string[]) =>
  files.filter((file) => !allowed.includes(file) && pattern.test(readFileSync(path.join(src, file), 'utf8')))

describe('every query goes through the company filter', () => {
  it('only lib/prisma.ts creates a Prisma client', () => {
    expect(offenders(/new PrismaClient\(/, ['lib/prisma.ts'])).toEqual([])
  })

  it('only code that runs before a company is known uses the unfiltered client', () => {
    expect(
      offenders(/\bunscopedPrisma\b/, [
        'lib/prisma.ts',
        'lib/utils/guard.ts', // session -> user
        'lib/utils/auth.ts', // login by email
        'lib/datasources/user.datasource.ts', // emails are unique across companies
        'lib/sync/edge-auth.ts', // local server authentication
        'lib/services/inactivity.service.ts', // the list of companies to sweep
        'lib/services/company.service.ts', // signup
        'lib/mcp/tokens.ts', // AI client key -> company
      ]),
    ).toEqual([])
  })

  it('nothing sends raw database commands', () => {
    // model-level aggregateRaw is filtered by the extension; these are not
    expect(offenders(/\$(runCommandRaw|queryRaw|executeRaw)/, ['lib/company/backfill.ts'])).toEqual([])
  })

  it('the app never sets a fallback company', () => {
    expect(offenders(/setFallbackCompany\(/, ['lib/tenant/context.ts'])).toEqual([])
  })
})
