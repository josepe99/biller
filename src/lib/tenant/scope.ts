/**
 * Prisma extension that keeps every query inside one company: it filters reads and writes by
 * `companyId`, stamps it on new records and refuses references to records of another company.
 * With no company it throws, so a forgotten context never returns everybody's data.
 */
import { Prisma, type PrismaClient } from '@prisma/client'
import { CustomError } from '../error/custom-error'
import { MONEY_FIELDS } from '../money'

/** Shared by all companies: the permission and plan catalogs, the company list and pairing codes. */
export const GLOBAL_MODELS = new Set(['Company', 'Plan', 'Permission', 'EdgePairingCode'])

const models = new Map(Prisma.dmmf.datamodel.models.map((model) => [model.name, model]))

const WHERE_OPERATIONS = new Set([
  'findUnique', 'findUniqueOrThrow', 'findFirst', 'findFirstOrThrow', 'findMany',
  'count', 'aggregate', 'groupBy', 'update', 'updateMany', 'delete', 'deleteMany', 'upsert',
])

type Data = Record<string, any>
type OwnerOf = (model: string, id: string) => Promise<string | null>

const WRITE_OPERATIONS = new Set(['create', 'createMany', 'update', 'updateMany', 'upsert', 'delete', 'deleteMany'])

const list = <T>(value: T | T[] | null | undefined): T[] => (value == null ? [] : Array.isArray(value) ? value : [value])

const foreignReference = () => new CustomError('El registro no existe.', 'FOREIGN_COMPANY_REFERENCE')

async function assertOwn(model: string, id: unknown, companyId: string, ownerOf: OwnerOf) {
  if (GLOBAL_MODELS.has(model) || typeof id !== 'string') return
  const owner = await ownerOf(model, id)
  // An unknown id is allowed: it may have been created earlier in the same transaction
  if (owner && owner !== companyId) throw foreignReference()
}

/** Checks the references of a `data` object and stamps `companyId` on it and on nested creates. */
async function scopeData(model: string, data: Data, companyId: string, ownerOf: OwnerOf, isCreate: boolean): Promise<Data> {
  const scoped: Data = { ...data }
  if (isCreate) scoped.companyId = companyId
  else delete scoped.companyId
  for (const field of MONEY_FIELDS[model] ?? []) {
    if (typeof scoped[field] === 'number') scoped[field] = Math.round(scoped[field])
  }

  for (const field of models.get(model)?.fields ?? []) {
    if (field.kind !== 'object') continue

    const foreignKey = field.relationFromFields?.[0]
    if (foreignKey && foreignKey in scoped) {
      const value = scoped[foreignKey]
      await assertOwn(field.type, value?.set ?? value, companyId, ownerOf)
    }

    const nested = scoped[field.name]
    if (!nested || typeof nested !== 'object') continue
    const child = { ...nested }
    for (const target of list<Data>(child.connect)) await assertOwn(field.type, target.id, companyId, ownerOf)
    for (const target of list<Data>(child.set)) await assertOwn(field.type, target.id, companyId, ownerOf)

    const create = async (item: Data) => scopeData(field.type, item, companyId, ownerOf, true)
    const scopeAll = async (value: Data | Data[], map: (item: Data) => Promise<Data>) =>
      Array.isArray(value) ? Promise.all(value.map(map)) : map(value)

    if (child.create) child.create = await scopeAll(child.create, create)
    if (child.createMany) child.createMany = { ...child.createMany, data: await scopeAll(child.createMany.data, create) }
    if (child.connectOrCreate) {
      child.connectOrCreate = await scopeAll(child.connectOrCreate, async (item) => {
        await assertOwn(field.type, item.where?.id, companyId, ownerOf)
        return { ...item, create: await create(item.create) }
      })
    }
    scoped[field.name] = child
  }
  return scoped
}

export function createTenantClient(
  base: PrismaClient,
  resolveCompanyId: () => Promise<string | null>,
  /** Throws when the company may not change data */
  assertWritable: (companyId: string, model: string) => Promise<void> = async () => {},
): PrismaClient {
  // A record never changes company, so a known owner can be remembered
  const owners = new Map<string, string>()
  const ownerOf: OwnerOf = async (model, id) => {
    const key = `${model}:${id}`
    const known = owners.get(key)
    if (known) return known
    const delegate = (base as any)[model[0].toLowerCase() + model.slice(1)]
    const found = await delegate.findUnique({ where: { id }, select: { companyId: true } })
    if (!found) return null
    if (owners.size > 10_000) owners.clear()
    owners.set(key, found.companyId)
    return found.companyId
  }

  return base.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (GLOBAL_MODELS.has(model)) return query(args)

          const companyId = await resolveCompanyId()
          if (!companyId) throw new CustomError('No company in this context.', 'NO_COMPANY')
          if (WRITE_OPERATIONS.has(operation)) await assertWritable(companyId, model)
          const scoped: Data = { ...(args as Data) }

          if (operation === 'aggregateRaw') {
            scoped.pipeline = [{ $match: { companyId: { $oid: companyId } } }, ...(scoped.pipeline ?? [])]
            return query(scoped as typeof args)
          }
          const isCreate = operation === 'create' || operation === 'createMany'
          if (!isCreate && !WHERE_OPERATIONS.has(operation)) {
            throw new CustomError(`Operation ${operation} cannot be scoped to a company.`, 'UNSCOPED_OPERATION')
          }

          if (WHERE_OPERATIONS.has(operation)) scoped.where = { ...scoped.where, companyId }

          if (isCreate) {
            scoped.data = Array.isArray(scoped.data)
              ? await Promise.all(scoped.data.map((item: Data) => scopeData(model, item, companyId, ownerOf, true)))
              : await scopeData(model, scoped.data, companyId, ownerOf, true)
          } else if (operation === 'upsert') {
            scoped.create = await scopeData(model, scoped.create, companyId, ownerOf, true)
            scoped.update = await scopeData(model, scoped.update, companyId, ownerOf, false)
          } else if (operation === 'update' || operation === 'updateMany') {
            scoped.data = await scopeData(model, scoped.data, companyId, ownerOf, false)
          }

          return query(scoped as typeof args)
        },
      },
    },
  }) as unknown as PrismaClient
}
