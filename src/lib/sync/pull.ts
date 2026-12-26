import type { EdgeNode, Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { BROWSER } from './edge-auth'
import { SyncHttpError } from './errors'

/**
 * Reference data the edge downloads (cloud -> edge), page by page, ordered by (updatedAt, id).
 * Shapes are exactly the `*Row` definitions of sync-protocol/schemas/sync.schema.json: a field that is
 * not listed there (a secret, an internal column) can never leave the cloud (additionalProperties:false
 * in the schema, and the contract test that scans every row definition).
 */

export const PULL_ENTITIES = [
  'permissions',
  'roles',
  'role_permissions',
  'users',
  'user_roles',
  'categories',
  'products',
  'customers',
  'checkouts',
  'settings',
  'cash_registers',
  'tombstones',
] as const
export type PullEntity = (typeof PULL_ENTITIES)[number]

/**
 * What a browser may download. Users (password hashes) and permissions never go to a phone; the few
 * customer fields a sale needs do, without contact details.
 */
const BROWSER_ENTITIES: readonly PullEntity[] = ['products', 'customers', 'settings', 'cash_registers', 'tombstones']

const forBrowser = (entity: PullEntity, row: Record<string, unknown>) =>
  entity === 'customers' ? { ...row, email: null, phone: null, address: null } : row

/** Only these Settings rows reach the edge (email/POS credentials live in `Connection`, never here). */
export const SYNCED_SETTINGS = ['business_setting', 'inactivity_setting'] as const

export const MAX_PULL_LIMIT = 500
export const DEFAULT_PULL_LIMIT = 200

export interface PullPage {
  entity: PullEntity
  items: Record<string, unknown>[]
  nextCursor: string | null
  hasMore: boolean
  serverTime: string
}

/* ---------------------------------- cursor ---------------------------------- */

interface Cursor {
  /** updatedAt (or deletedAt for tombstones) of the last row returned, ISO */
  u: string
  /** id of the last row returned */
  i: string
}

export const encodeCursor = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString('base64url')

export function decodeCursor(raw: string | null | undefined): Cursor | null {
  if (!raw) return null
  try {
    const c = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
    if (typeof c?.u === 'string' && typeof c?.i === 'string' && !Number.isNaN(Date.parse(c.u))) return c
  } catch {
    // fall through
  }
  throw new SyncHttpError(400, 'INVALID_CURSOR', 'El cursor de sincronización no es válido.')
}

/** `(field, id) > cursor`, i.e. strictly after the last row of the previous page (ties on the date broken by id). */
const after = (field: 'updatedAt' | 'deletedAt', cursor: Cursor | null) =>
  cursor
    ? { OR: [{ [field]: { gt: new Date(cursor.u) } }, { [field]: new Date(cursor.u), id: { gt: cursor.i } }] }
    : {}

/* ------------------------------------ rows ----------------------------------- */

const iso = (d: Date) => d.toISOString()
const isoOrNull = (d: Date | null | undefined) => (d ? d.toISOString() : null)

type Mapper<T> = (row: T) => Record<string, unknown>

const mapUser: Mapper<Prisma.UserGetPayload<object>> = (r) => ({
  id: r.id, email: r.email, name: r.name, lastname: r.lastname, password: r.password, role: r.role,
  deletedAt: isoOrNull(r.deletedAt), updatedAt: iso(r.updatedAt),
})
const mapRole: Mapper<Prisma.RoleGetPayload<object>> = (r) => ({
  id: r.id, name: r.name, description: r.description ?? null, deletedAt: isoOrNull(r.deletedAt), updatedAt: iso(r.updatedAt),
})
const mapPermission: Mapper<Prisma.PermissionGetPayload<object>> = (r) => ({
  id: r.id, name: r.name, description: r.description ?? null, resource: r.resource, action: r.action,
  deletedAt: isoOrNull(r.deletedAt), updatedAt: iso(r.updatedAt),
})
const mapRolePermission: Mapper<Prisma.RolePermissionGetPayload<object>> = (r) => ({
  id: r.id, roleId: r.roleId, permissionId: r.permissionId, deletedAt: isoOrNull(r.deletedAt), updatedAt: iso(r.updatedAt),
})
const mapUserRole: Mapper<Prisma.UserRoleAssignmentGetPayload<object>> = (r) => ({
  id: r.id, userId: r.userId, roleId: r.roleId, deletedAt: isoOrNull(r.deletedAt), updatedAt: iso(r.updatedAt),
})
const mapCategory: Mapper<Prisma.CategoryGetPayload<object>> = (r) => ({
  id: r.id, name: r.name, color: r.color ?? null, deletedAt: isoOrNull(r.deletedAt), updatedAt: iso(r.updatedAt),
})
const mapProduct: Mapper<Prisma.ProductGetPayload<object>> = (r) => ({
  id: r.id, name: r.name, description: r.description ?? null, price: r.price, barcode: r.barcode ?? null, stock: r.stock,
  categoryId: r.categoryId ?? null, discount: r.discount ?? 0, unity: r.unity, iva: r.iva,
  deletedAt: isoOrNull(r.deletedAt), updatedAt: iso(r.updatedAt),
})
const mapCustomer: Mapper<Prisma.CustomerGetPayload<object>> = (r) => ({
  id: r.id, name: r.name, email: r.email ?? null, phone: r.phone ?? null, address: r.address ?? null, ruc: r.ruc ?? null,
  deletedAt: isoOrNull(r.deletedAt), updatedAt: iso(r.updatedAt),
})
export const mapCheckout: Mapper<Prisma.CheckoutGetPayload<object>> = (r) => ({
  id: r.id, name: r.name, description: r.description ?? null, invoicePrefix: r.invoicePrefix, invoiceMiddle: r.invoiceMiddle,
  invoiceSequence: r.invoiceSequence, isPrincipal: r.isPrincipal ?? false, deletedAt: isoOrNull(r.deletedAt), updatedAt: iso(r.updatedAt),
})
const mapSetting: Mapper<Prisma.SettingsGetPayload<object>> = (r) => ({
  id: r.id, name: r.name, values: r.values, updatedAt: iso(r.updatedAt),
})
const mapCashRegister: Mapper<Prisma.CashRegisterGetPayload<object>> = (r) => ({
  id: r.id, checkoutId: r.checkoutId, openedById: r.openedById, closedById: r.closedById ?? null, openedAt: iso(r.openedAt),
  closedAt: isoOrNull(r.closedAt), status: r.status, initialCash: r.initialCash ?? 0,
  expectedMoney: (r.expectedMoney as Record<string, number> | null) ?? null,
  missingMoney: (r.missingMoney as Record<string, number> | null) ?? null,
  openingNotes: r.openingNotes ?? null, closingNotes: r.closingNotes ?? null,
  deletedAt: isoOrNull(r.deletedAt), updatedAt: iso(r.updatedAt),
})
const mapTombstone: Mapper<Prisma.SyncTombstoneGetPayload<object>> = (r) => ({
  id: r.id, entity: r.entity, entityId: r.entityId, deletedAt: iso(r.deletedAt),
})

/* ---------------------------------- queries ---------------------------------- */

const byUpdated = [{ updatedAt: 'asc' as const }, { id: 'asc' as const }]

interface Source {
  field: 'updatedAt' | 'deletedAt'
  fetch(edge: EdgeNode, cursor: Cursor | null, take: number): Promise<any[]>
  map: Mapper<any>
}

const simple = (delegate: { findMany: (args: any) => Promise<any[]> }, map: Mapper<any>): Source => ({
  field: 'updatedAt',
  map,
  fetch: (_edge, cursor, take) => delegate.findMany({ where: after('updatedAt', cursor), orderBy: byUpdated, take }),
})

const SOURCES: Record<Exclude<PullEntity, 'cash_registers'>, Source> = {
  permissions: simple(prisma.permission, mapPermission),
  roles: simple(prisma.role, mapRole),
  role_permissions: simple(prisma.rolePermission, mapRolePermission),
  users: simple(prisma.user, mapUser),
  user_roles: simple(prisma.userRoleAssignment, mapUserRole),
  categories: simple(prisma.category, mapCategory),
  products: simple(prisma.product, mapProduct),
  customers: simple(prisma.customer, mapCustomer),
  // Only the checkouts this edge runs: it asks the cloud for invoice numbers of every checkout it holds, so it must not
  // learn about (nor try to number) anyone else's. Assigning a checkout touches its `updatedAt`, so the edge sees it.
  checkouts: {
    field: 'updatedAt',
    map: mapCheckout,
    fetch: (edge, cursor, take) =>
      prisma.checkout.findMany({
        where: { AND: [{ id: { in: edge.checkoutIds } }, after('updatedAt', cursor)] },
        orderBy: byUpdated,
        take,
      }),
  },
  settings: {
    field: 'updatedAt',
    map: mapSetting,
    fetch: (_edge, cursor, take) =>
      prisma.settings.findMany({
        where: { AND: [{ name: { in: [...SYNCED_SETTINGS] } }, after('updatedAt', cursor)] },
        orderBy: byUpdated,
        take,
      }),
  },
  tombstones: {
    field: 'deletedAt',
    map: mapTombstone,
    fetch: (_edge, cursor, take) =>
      prisma.syncTombstone.findMany({ where: after('deletedAt', cursor), orderBy: [{ deletedAt: 'asc' }, { id: 'asc' }], take }),
  },
}

/**
 * One page of an entity. `limit` is clamped to 1..500. The page is built with `limit + 1` rows to know
 * whether more follow, and the cursor points at the last row RETURNED.
 */
export async function pullPage(
  edge: EdgeNode,
  input: { entity: string; cursor?: string | null; limit?: number },
  now = new Date(),
): Promise<PullPage> {
  if (!(PULL_ENTITIES as readonly string[]).includes(input.entity)) {
    throw new SyncHttpError(400, 'UNKNOWN_ENTITY', `Entidad desconocida: ${input.entity}`)
  }
  const entity = input.entity as PullEntity
  const isBrowser = edge.kind === BROWSER
  if (isBrowser && !BROWSER_ENTITIES.includes(entity)) {
    throw new SyncHttpError(403, 'ENTITY_NOT_ALLOWED', 'Este equipo no puede descargar esos datos.')
  }
  const cursor = decodeCursor(input.cursor)
  const limit = Math.min(Math.max(Math.floor(Number(input.limit) || DEFAULT_PULL_LIMIT), 1), MAX_PULL_LIMIT)

  if (entity === 'cash_registers') return pullCashRegisters(edge, cursor, now)

  const source = SOURCES[entity]
  const rows = await source.fetch(edge, cursor, limit + 1)
  const hasMore = rows.length > limit
  const page = rows.slice(0, limit)
  const last = page[page.length - 1]
  return {
    entity,
    items: page.map(source.map).map((row) => (isBrowser ? forBrowser(entity, row) : row)),
    nextCursor: last ? encodeCursor({ u: (last[source.field] as Date).toISOString(), i: last.id }) : (input.cursor ?? null),
    hasMore,
    serverTime: now.toISOString(),
  }
}

/**
 * Cash registers: only at the FIRST pull (no cursor) and only the OPEN ones of the edge's checkouts, so a
 * register opened in the cloud before pairing is not lost. From then on the edge owns its registers and
 * nothing is sent back.
 */
async function pullCashRegisters(edge: EdgeNode, cursor: Cursor | null, now: Date): Promise<PullPage> {
  const base = { entity: 'cash_registers' as const, hasMore: false, serverTime: now.toISOString() }
  if (cursor) return { ...base, items: [], nextCursor: encodeCursor(cursor) }
  const rows = await prisma.cashRegister.findMany({
    where: { checkoutId: { in: edge.checkoutIds }, status: 'OPEN', OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] },
    orderBy: byUpdated,
  })
  return { ...base, items: rows.map(mapCashRegister), nextCursor: encodeCursor({ u: now.toISOString(), i: '' }) }
}
