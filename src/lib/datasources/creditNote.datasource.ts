import { BaseDatasource } from './base.datasource';
import { prisma } from '@/lib/prisma';
import { CreditNoteStatus, type Prisma } from '@prisma/client';
import { buildPage, normalizePagination, type PaginationParams } from '@/lib/utils/pagination';
import { LIVE_ITEMS, LIVE_SALE } from '@/lib/constants/sale-filters';
import { changeSale } from '@/lib/stock/ledger';
import { CustomError } from '@/lib/error/custom-error';

interface CreditNoteItemInput {
  saleItemId?: string;
  productId?: string;
  quantity?: number;
  unitPrice?: number;
  total?: number;
  reason?: string;
}

interface CreateCreditNoteInput {
  saleId: string;
  issuedById: string;
  reason?: string;
  status?: CreditNoteStatus;
  creditNoteNumber?: string;
  items: CreditNoteItemInput[];
}

export interface CreditNotePageParams extends PaginationParams {
  /** Partial, case-insensitive match on note number, sale number, customer name or RUC */
  search?: string;
  status?: CreditNoteStatus;
}

/** Same fields the credit note search has always covered. */
function searchWhere(term: string): Prisma.CreditNoteWhereInput {
  return {
    OR: [
      { creditNoteNumber: { contains: term, mode: 'insensitive' } },
      { sale: { saleNumber: { contains: term, mode: 'insensitive' } } },
      {
        sale: {
          customer: {
            OR: [
              { name: { contains: term, mode: 'insensitive' } },
              { ruc: { contains: term, mode: 'insensitive' } },
            ],
          },
        },
      },
    ],
  };
}

/** Units of each sale line already covered by credit notes that are not cancelled. */
async function returnedByLine(db: Prisma.TransactionClient, saleId: string, exceptNoteId?: string) {
  const notes = await db.creditNote.findMany({
    where: {
      saleId,
      deletedAt: null,
      status: { not: CreditNoteStatus.CANCELLED },
      ...(exceptNoteId ? { id: { not: exceptNoteId } } : {}),
    },
    select: { items: { select: { saleItemId: true, quantity: true } } },
  });
  const returned = new Map<string, number>();
  for (const item of notes.flatMap((note) => note.items)) {
    if (item.saleItemId) returned.set(item.saleItemId, (returned.get(item.saleItemId) ?? 0) + item.quantity);
  }
  return returned;
}

/** Throws when the lines, added to what was already returned, exceed what was sold. */
function assertReturnable(
  requested: { saleItemId: string | null; quantity: number }[],
  sold: { id: string; quantity: number }[],
  returned: Map<string, number>,
) {
  const taken = new Map(returned);
  for (const item of requested) {
    const line = sold.find((l) => l.id === item.saleItemId);
    if (!line) throw new CustomError('El ítem no pertenece a la venta.', 'INVALID_RETURN');
    const left = line.quantity - (taken.get(line.id) ?? 0);
    if (item.quantity > left) {
      throw new CustomError(`No se puede devolver ${item.quantity}: quedan ${left} de ese producto.`, 'INVALID_RETURN');
    }
    taken.set(line.id, (taken.get(line.id) ?? 0) + item.quantity);
  }
}

export class CreditNoteDatasource extends BaseDatasource<'creditNote'> {
  constructor() {
    super('creditNote');
  }

  async getAllDetailed(limit = 50, offset = 0) {
    return prisma.creditNote.findMany({
      where: { deletedAt: null },
      orderBy: { issuedAt: 'desc' },
      skip: offset,
      take: limit,
      include: {
        sale: {
          include: {
            customer: true,
          },
        },
        issuedBy: { select: { id: true, name: true } }, // never the password hash
        items: {
          include: {
            product: true,
            saleItem: true,
          },
        },
      },
    });
  }

  /** One page of credit notes (newest first), optionally searched / filtered, with the total count for the pager. */
  async getPageDetailed(params: CreditNotePageParams = {}) {
    const { page, pageSize, skip, take } = normalizePagination(params);
    const term = params.search?.trim();
    const where: Prisma.CreditNoteWhereInput = {
      deletedAt: null,
      ...(params.status ? { status: params.status } : {}),
      ...(term ? searchWhere(term) : {}),
    };
    const [items, totalCount] = await Promise.all([
      prisma.creditNote.findMany({
        where,
        orderBy: [{ issuedAt: 'desc' }, { id: 'asc' }],
        skip,
        take,
        include: {
          sale: { include: { customer: true } },
          issuedBy: { select: { id: true, name: true } }, // never the password hash
          items: { include: { product: true, saleItem: true } },
        },
      }),
      prisma.creditNote.count({ where }),
    ]);
    return buildPage(items, totalCount, page, pageSize);
  }

  async getByIdDetailed(id: string) {
    return prisma.creditNote.findUnique({
      where: { id, deletedAt: null },
      include: {
        sale: {
          include: {
            customer: true,
            saleItems: { where: LIVE_ITEMS },
          },
        },
        issuedBy: { select: { id: true, name: true } }, // never the password hash
        items: {
          include: {
            product: true,
            saleItem: true,
          },
        },
      },
    });
  }

  async search(term: string, limit = 20) {
    const query = term.trim();
    return prisma.creditNote.findMany({
      where: { deletedAt: null, ...searchWhere(query) },
      orderBy: { issuedAt: 'desc' },
      take: limit,
      include: {
        sale: { include: { customer: true } },
        issuedBy: { select: { id: true, name: true } }, // never the password hash
      },
    });
  }

  async getSuggestedNumberForSale(saleId: string) {
    const sale = await prisma.sale.findUnique({
      where: { id: saleId, ...LIVE_SALE },
      select: { saleNumber: true },
    });

    if (!sale) {
      throw new Error('Venta no encontrada o eliminada.');
    }

    const existingCount = await prisma.creditNote.count({
      where: { saleId },
    });

    return `${sale.saleNumber}-NC${String(existingCount + 1).padStart(2, '0')}`;
  }

  /** Quantity of each line of a sale that can no longer be returned. */
  async getReturnedQuantities(saleId: string): Promise<Record<string, number>> {
    return Object.fromEntries(await returnedByLine(prisma, saleId));
  }

  async updateStatus(id: string, data: { status: CreditNoteStatus; reason?: string }) {
    const { saleId } = await prisma.creditNote.findUniqueOrThrow({ where: { id }, select: { saleId: true } });
    return changeSale(saleId, async (tx) => {
      const note = await tx.creditNote.findUniqueOrThrow({
        where: { id },
        include: { items: true, sale: { include: { saleItems: { where: LIVE_ITEMS } } } },
      });
      // Reinstating a cancelled note returns goods again: check there is still room
      if (note.status === CreditNoteStatus.CANCELLED && data.status !== CreditNoteStatus.CANCELLED) {
        assertReturnable(note.items, note.sale.saleItems, await returnedByLine(tx, saleId, id));
      }
      return tx.creditNote.update({
        where: { id },
        data: {
          status: data.status,
          ...(data.reason !== undefined ? { reason: data.reason } : {}),
        },
        include: {
          sale: { include: { customer: true } },
          issuedBy: { select: { id: true, name: true } }, // never the password hash
          items: { include: { product: true, saleItem: true } },
        },
      });
    });
  }

  /** Product and price always come from the sale: what the browser sends for them is ignored. */
  async create(input: CreateCreditNoteInput) {
    if (!input.items.length) {
      throw new CustomError('Debes proporcionar al menos un ítem para la nota de crédito.', 'INVALID_RETURN');
    }

    return changeSale(input.saleId, async (tx) => {
      const sale = await tx.sale.findUnique({
        where: { id: input.saleId, ...LIVE_SALE },
        include: { saleItems: { where: LIVE_ITEMS } },
      });
      if (!sale) throw new CustomError('Venta no encontrada o eliminada.', 'INVALID_RETURN');
      if (sale.status === 'CANCELLED') throw new CustomError('La venta está anulada.', 'INVALID_RETURN');

      const preparedItems = input.items.map((item) => {
        const line = sale.saleItems.find((l) => l.id === item.saleItemId);
        if (!line) throw new CustomError('El ítem no pertenece a la venta.', 'INVALID_RETURN');
        const quantity = item.quantity ?? line.quantity;
        if (!Number.isInteger(quantity) || quantity <= 0) {
          throw new CustomError('La cantidad a devolver debe ser un número entero mayor que cero.', 'INVALID_RETURN');
        }
        return {
          saleItemId: line.id,
          productId: line.productId,
          quantity,
          unitPrice: line.unitPrice,
          total: quantity * line.unitPrice,
          reason: item.reason,
        };
      });
      assertReturnable(preparedItems, sale.saleItems, await returnedByLine(tx, input.saleId));

      const existingCount = await tx.creditNote.count({ where: { saleId: input.saleId } });
      const creditNoteNumber =
        input.creditNoteNumber ?? `${sale.saleNumber}-NC${String(existingCount + 1).padStart(2, '0')}`;
      if (await tx.creditNote.findFirst({ where: { creditNoteNumber }, select: { id: true } })) {
        throw new CustomError('El número de nota de crédito ya existe.', 'INVALID_RETURN');
      }

      return tx.creditNote.create({
        data: {
          creditNoteNumber,
          saleId: input.saleId,
          issuedById: input.issuedById,
          total: preparedItems.reduce((sum, item) => sum + item.total, 0),
          reason: input.reason,
          status: input.status ?? CreditNoteStatus.ISSUED,
          deletedAt: null,
          items: { create: preparedItems },
        },
        include: {
          sale: { include: { customer: true } },
          issuedBy: { select: { id: true, name: true } }, // never the password hash
          items: { include: { product: true, saleItem: true } },
        },
      });
    });
  }
}

export const creditNoteDatasource = new CreditNoteDatasource();
