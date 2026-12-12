import { BaseDatasource } from './base.datasource';
import { prisma } from '@/lib/prisma';
import { CreditNoteStatus, type Prisma } from '@prisma/client';
import { buildPage, normalizePagination, type PaginationParams } from '@/lib/utils/pagination';
import { LIVE_ITEMS, LIVE_SALE } from '@/lib/constants/sale-filters';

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

  async updateStatus(id: string, data: { status: CreditNoteStatus; reason?: string }) {
    return prisma.creditNote.update({
      where: { id },
      data: {
        status: data.status,
        ...(data.reason !== undefined ? { reason: data.reason } : {}),
      },
      include: {
        sale: { include: { customer: true } },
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

  async create(input: CreateCreditNoteInput) {
    const sale = await prisma.sale.findUnique({
      where: { id: input.saleId, ...LIVE_SALE },
      include: { saleItems: { where: LIVE_ITEMS } },
    });

    if (!sale) {
      throw new Error('Venta no encontrada o eliminada.');
    }

    if (!input.items.length) {
      throw new Error('Debes proporcionar al menos un ítem para la nota de crédito.');
    }

    const saleItemsMap = new Map(sale.saleItems.map((item) => [item.id, item]));

    const existingCount = await prisma.creditNote.count({
      where: { saleId: input.saleId },
    });

    const fallbackNumber = `${sale.saleNumber}-NC${String(existingCount + 1).padStart(2, '0')}`;
    const creditNoteNumber = input.creditNoteNumber ?? fallbackNumber;

    const numberExists = await prisma.creditNote.findUnique({
      where: { creditNoteNumber },
    });

    if (numberExists) {
      throw new Error('El número de nota de crédito ya existe.');
    }

    const preparedItems = input.items.map((item) => {
      const baseSaleItem = item.saleItemId ? saleItemsMap.get(item.saleItemId) : undefined;
      const quantity = item.quantity ?? baseSaleItem?.quantity ?? 0;
      const unitPrice = item.unitPrice ?? baseSaleItem?.unitPrice ?? 0;
      const productId = item.productId ?? baseSaleItem?.productId;
      const total = item.total ?? quantity * unitPrice;

      if (!productId) {
        throw new Error('Cada ítem debe tener un producto asociado.');
      }

      return {
        saleItemId: item.saleItemId,
        productId,
        quantity,
        unitPrice,
        total,
        reason: item.reason,
      };
    });

    const total = preparedItems.reduce((acc, item) => acc + item.total, 0);

    return prisma.creditNote.create({
      data: {
        creditNoteNumber,
        saleId: input.saleId,
        issuedById: input.issuedById,
        total,
        reason: input.reason,
        status: input.status ?? CreditNoteStatus.ISSUED,
        deletedAt: null,
        items: {
          create: preparedItems,
        },
      },
      include: {
        sale: { include: { customer: true } },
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
}

export const creditNoteDatasource = new CreditNoteDatasource();

