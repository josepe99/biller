import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Guard: a local server learns about deletions only through `SyncTombstone` rows. A raw
 * `prisma.<synced entity>.delete(...)` would remove a row without leaving one, and every edge would keep
 * selling a product that no longer exists. Use `deleteWithTombstone` / `deleteManyWithTombstones`
 * (src/lib/sync/tombstones.ts) or a soft delete (`deletedAt`).
 */
const SYNCED = ['user', 'role', 'permission', 'userRoleAssignment', 'rolePermission', 'category', 'product', 'customer', 'checkout', 'settings', 'cashRegister']
const RAW = new RegExp(`\\b(?:prisma|tx|client)\\.(?:${SYNCED.join('|')})\\.(?:delete|deleteMany)\\s*\\(`)
const ALLOWED = [path.join('src', 'lib', 'sync', 'tombstones.ts')]

const root = path.resolve(__dirname, '../..')
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) return name === 'node_modules' || name === '.next' ? [] : files(full)
    return /\.(ts|tsx)$/.test(name) ? [full] : []
  })
}

describe('hard deletes of synced entities', () => {
  it('never bypass the tombstone helpers', () => {
    const offenders = files(path.join(root, 'src'))
      .filter((f) => !ALLOWED.some((a) => f.endsWith(a)))
      .flatMap((f) =>
        readFileSync(f, 'utf8')
          .split(/\r?\n/)
          .map((line, i) => ({ f: path.relative(root, f), n: i + 1, line }))
          .filter(({ line }) => RAW.test(line) && !line.trim().startsWith('//')),
      )
      .map(({ f, n, line }) => `${f}:${n}  ${line.trim()}`)
    expect(offenders, 'use deleteWithTombstone / deleteManyWithTombstones (src/lib/sync/tombstones.ts)').toEqual([])
  })

  it('the guard itself recognises the patterns it is meant to catch', () => {
    for (const bad of [
      'await prisma.product.delete({ where: { id } })',
      'return prisma.user.deleteMany({ where: {} })',
      '  await tx.rolePermission.deleteMany({',
      'prisma.cashRegister.delete({ where: { id } });',
    ]) {
      expect(RAW.test(bad), bad).toBe(true)
    }
    for (const fine of ['prisma.session.deleteMany({})', 'prisma.saleItem.delete({})', 'await deleteWithTombstone("product", id)', 'prisma.product.update({})']) {
      expect(RAW.test(fine), fine).toBe(false)
    }
  })
})
