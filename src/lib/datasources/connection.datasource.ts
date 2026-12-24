import type { ConnectionStatus, ConnectionType, Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

/** MongoDB: `deletedAt: null` does not match documents where the field is missing, so match both. */
const notDeleted = { OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] };

type Tx = Prisma.TransactionClient;

export interface ConnectionInput {
  type: ConnectionType;
  name: string;
  description?: string | null;
  config: Prisma.InputJsonValue;
  status?: ConnectionStatus;
  /** true = becomes THE default of its type; undefined = keep as is */
  isDefault?: boolean;
}

export class DuplicateConnectionError extends Error {
  constructor() {
    super('Ya existe una conexión de este tipo con ese nombre.');
  }
}

/**
 * Default rules for one type (runs inside the same transaction as every change):
 *  - at most ONE default, and it must be ACTIVE (an inactive connection is never the default);
 *  - when there is no active default (removed / disabled), the ACTIVE connection created first
 *    (oldest `createdAt`) takes over;
 *  - when no active connection is left, the type simply has no default.
 */
async function normalizeDefault(tx: Tx, type: ConnectionType) {
  const rows = await tx.connection.findMany({
    where: { type, ...notDeleted },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const active = rows.filter((row) => row.status === 'ACTIVE');
  const keep = active.find((row) => row.isDefault) ?? active[0] ?? null;

  const wrong = rows.filter((row) => row.isDefault && row.id !== keep?.id).map((row) => row.id);
  if (wrong.length) {
    await tx.connection.updateMany({ where: { id: { in: wrong } }, data: { isDefault: false } });
  }
  if (keep && !keep.isDefault) {
    await tx.connection.update({ where: { id: keep.id }, data: { isDefault: true } });
  }
}

export class ConnectionDatasource {
  async list(type?: ConnectionType) {
    return prisma.connection.findMany({
      where: { ...(type ? { type } : {}), ...notDeleted },
      orderBy: [{ type: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async getById(id: string) {
    return prisma.connection.findFirst({ where: { id, ...notDeleted } });
  }

  /**
   * Connections of a type in the order the app must try them: the default first, then the
   * rest by creation date. `onlyActive` drops INACTIVE ones (what the app uses to connect).
   */
  async listOrdered(type: ConnectionType, options: { onlyActive?: boolean } = {}) {
    return prisma.connection.findMany({
      where: { type, ...(options.onlyActive ? { status: 'ACTIVE' as const } : {}), ...notDeleted },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
  }

  /** The preferred connection of a type: the default, otherwise the oldest. */
  async getDefault(type: ConnectionType, options: { onlyActive?: boolean } = {}) {
    return (await this.listOrdered(type, options))[0] ?? null;
  }

  /**
   * Creates the connection, or updates the one with the same (type, name); restores it if it was
   * soft-deleted. Default rules are re-applied afterwards.
   */
  async upsert(input: ConnectionInput) {
    const name = input.name.trim();
    return prisma.$transaction(async (tx) => {
      const existing = await tx.connection.findFirst({ where: { type: input.type, name }, select: { id: true } });
      const changes = {
          description: input.description ?? null,
          config: input.config,
          ...(input.status ? { status: input.status } : {}),
          ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
          deletedAt: null,
      };
      const saved = existing
        ? await tx.connection.update({ where: { id: existing.id }, data: changes })
        : await tx.connection.create({ data: {
          type: input.type,
          name,
          description: input.description ?? null,
          config: input.config,
          status: input.status ?? 'ACTIVE',
          isDefault: input.isDefault ?? false,
          deletedAt: null,
        } });
      if (input.isDefault) {
        await tx.connection.updateMany({
          where: { type: input.type, id: { not: saved.id } },
          data: { isDefault: false },
        });
      }
      await normalizeDefault(tx, input.type);
      return tx.connection.findUniqueOrThrow({ where: { id: saved.id } });
    });
  }

  /** Creates a new connection; fails when the (type, name) pair is taken by a live connection. */
  async create(input: ConnectionInput) {
    const name = input.name.trim();
    const taken = await prisma.connection.findFirst({ where: { type: input.type, name, ...notDeleted } });
    if (taken) throw new DuplicateConnectionError();
    return this.upsert({ ...input, name });
  }

  /** Edits a connection by id (name, description, config, status, default). The type never changes. */
  async update(id: string, data: Partial<Omit<ConnectionInput, 'type'>>) {
    return prisma.$transaction(async (tx) => {
      const current = await tx.connection.findFirst({ where: { id, ...notDeleted } });
      if (!current) return null;
      const name = data.name?.trim();
      if (name && name !== current.name) {
        const taken = await tx.connection.findFirst({
          where: { type: current.type, name, id: { not: id }, ...notDeleted },
        });
        if (taken) throw new DuplicateConnectionError();
      }
      await tx.connection.update({
        where: { id },
        data: {
          ...(name ? { name } : {}),
          ...(data.description !== undefined ? { description: data.description } : {}),
          ...(data.config !== undefined ? { config: data.config } : {}),
          ...(data.status ? { status: data.status } : {}),
          ...(data.isDefault !== undefined ? { isDefault: data.isDefault } : {}),
        },
      });
      if (data.isDefault) {
        await tx.connection.updateMany({
          where: { type: current.type, id: { not: id } },
          data: { isDefault: false },
        });
      }
      await normalizeDefault(tx, current.type);
      return tx.connection.findUniqueOrThrow({ where: { id } });
    });
  }

  /** Enable / disable. Disabling the default hands it to the next active one (or leaves none). */
  async setStatus(id: string, status: ConnectionStatus) {
    return this.update(id, { status });
  }

  /** Makes this connection the only default of its type. Inactive connections can't be the default. */
  async setDefault(id: string) {
    return prisma.$transaction(async (tx) => {
      const target = await tx.connection.findFirst({ where: { id, ...notDeleted } });
      if (!target || target.status !== 'ACTIVE') return null;
      await tx.connection.updateMany({
        where: { type: target.type, id: { not: id } },
        data: { isDefault: false },
      });
      await tx.connection.update({ where: { id }, data: { isDefault: true } });
      await normalizeDefault(tx, target.type);
      return tx.connection.findUniqueOrThrow({ where: { id } });
    });
  }

  /** Soft delete. If it was the default, the oldest remaining ACTIVE one of the type takes over. */
  async softDelete(id: string) {
    return prisma.$transaction(async (tx) => {
      const removed = await tx.connection.update({
        where: { id },
        data: { deletedAt: new Date(), isDefault: false },
      });
      await normalizeDefault(tx, removed.type);
      return removed;
    });
  }
}

export const connectionDatasource = new ConnectionDatasource();
