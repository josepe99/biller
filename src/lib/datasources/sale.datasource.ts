import { BaseDatasource } from "./base.datasource";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { SaleStatus } from "@prisma/client";
import type { InvoiceFilters } from "@/lib/types/invoices";
import { LIVE_ITEMS, LIVE_SALE } from "@/lib/constants/sale-filters";
import { changeSale, inTransaction, syncSaleStock } from "@/lib/stock/ledger";
import { wholeTotals } from "@/lib/money";

type SaleWithRelations = Awaited<
  ReturnType<typeof prisma.sale.findMany>
> extends Array<infer T>
  ? T
  : never;

export class SaleDatasource extends BaseDatasource<"sale"> {
  constructor() {
    super("sale");
  }

  /**
   * Creates a sale, its items, and its transactions (multi-payment).
   * @param saleData - Sale data, including items and payments.
   * @returns The created sale with items and transactions.
   */
  async create(saleData: {
    sale: {
      saleNumber: string;
      total: number;
      subtotal: number;
      tax?: number;
      discount?: number;
      status?: import("@prisma/client").SaleStatus;
      userId: string;
      customerId?: string;
      checkoutId: string;
      cashRegisterId?: string;
      notes?: string;
      createdAt?: Date;
      updatedAt?: Date;
      deletedAt?: Date | null;
    };
    items: Array<{
      quantity: number;
      unitPrice: number;
      total: number;
      productId: string;
      listPrice?: number;
      discountPercent?: number;
    }>;
    payments: Array<{
      paymentMethod: import("@prisma/client").PaymentMethod;
      movement: import("@prisma/client").MovementType;
      description?: string;
      amount: number;
      userId?: string;
      checkoutId?: string;
      cashRegisterId?: string;
      createdAt?: Date;
      updatedAt?: Date;
      deletedAt?: Date | null;
      voucherIdentifier?: string; // Identificador de comprobante para pagos no efectivos
    }>;
  }) {
    return await inTransaction(async (tx) => {
      const sale = await tx.sale.create({
      data: {
        ...wholeTotals(saleData.sale),
        stockTracked: true,
        deletedAt: null,
        saleItems: {
          create: saleData.items.map(
            ({ quantity, unitPrice, total, productId, listPrice, discountPercent }) => ({
              quantity,
              unitPrice,
              total,
              ...(listPrice !== undefined ? { listPrice } : {}),
              ...(discountPercent ? { discountPercent } : {}),
              product: { connect: { id: productId } },
            })
          ),
        },
        transactions: {
          create: saleData.payments.map((payment) => {
            // Si el método no es efectivo y tiene voucherIdentifier, lo incluimos
            if (payment.paymentMethod !== "CASH" && payment.voucherIdentifier) {
              return {
                ...payment,
                voucherIdentifier: payment.voucherIdentifier,
              };
            }
            // Si es efectivo o no tiene voucher, lo mandamos igual (sin voucherIdentifier)
            const { voucherIdentifier, ...rest } = payment;
            return rest;
          }),
        },
      },
      include: {
        saleItems: true,
        transactions: true,
      },
      });
      await syncSaleStock(tx, sale.id);
      return sale;
    });
  }

  /** Status changes move stock (cancelling gives it back), so every update goes through the ledger. */
  async update(saleId: string, data: any) {
    return changeSale(saleId, (tx) => tx.sale.update({ where: { id: saleId }, data }));
  }

  async getBySaleNumber(saleNumber: string) {
    return await prisma.sale.findFirst({
      where: { saleNumber, ...LIVE_SALE },
      include: {
        saleItems: { where: LIVE_ITEMS, include: { product: true } },
        user: { select: { id: true, name: true, lastname: true, email: true, role: true } },
        customer: true,
      },
    });
  }

  async getById(id: string) {
    return await prisma.sale.findUnique({
      where: { id, ...LIVE_SALE },
      include: {
        saleItems: { where: LIVE_ITEMS, include: { product: true } },
        user: { select: { id: true, name: true, lastname: true, email: true, role: true } },
        customer: true,
      },
    });
  }

  async getSalesHistory(userId: string, limit = 50, offset = 0) {
    return await prisma.sale.findMany({
      skip: offset,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        saleItems: { where: LIVE_ITEMS, include: { product: true } },
        user: { select: { id: true, name: true, lastname: true, email: true, role: true } },
        customer: true,
      },
      where: { ...LIVE_SALE, userId: userId },
    });
  }

  async getInvoicesWithFilters(
    filters: InvoiceFilters = {},
    limit = 50,
    offset = 0
  ): Promise<{ sales: SaleWithRelations[]; totalCount: number }> {
    const {
      cashierId,
      statuses,
      dateFrom,
      dateTo,
      minTotal,
      maxTotal,
      search,
    } = filters;

    const conditions: Prisma.SaleWhereInput[] = [LIVE_SALE];

    if (cashierId) {
      conditions.push({ userId: cashierId });
    }

    if (Array.isArray(statuses) && statuses.length > 0) {
      const allowedStatuses = (Object.values(SaleStatus) as string[]).filter(
        Boolean
      );
      const normalizedStatuses = statuses
        .filter(
          (status): status is string =>
            typeof status === "string" && allowedStatuses.includes(status)
        )
        .map((status) => status as SaleStatus);

      if (normalizedStatuses.length > 0) {
        conditions.push({ status: { in: normalizedStatuses } });
      }
    }

    const fromDate = dateFrom ? new Date(dateFrom) : undefined;
    const toDate = dateTo ? new Date(dateTo) : undefined;
    if (toDate) {
      toDate.setHours(23, 59, 59, 999);
    }

    if (fromDate || toDate) {
      const range: Prisma.DateTimeFilter = {};
      if (fromDate) {
        range.gte = fromDate;
      }
      if (toDate) {
        range.lte = toDate;
      }
      conditions.push({ createdAt: range });
    }

    const min =
      typeof minTotal === "number" && !Number.isNaN(minTotal)
        ? minTotal
        : undefined;
    const max =
      typeof maxTotal === "number" && !Number.isNaN(maxTotal)
        ? maxTotal
        : undefined;

    if (min !== undefined || max !== undefined) {
      const totalRange: Prisma.FloatFilter = {};
      if (min !== undefined) {
        totalRange.gte = min;
      }
      if (max !== undefined) {
        totalRange.lte = max;
      }
      conditions.push({ total: totalRange });
    }

    if (search && search.trim()) {
      const term = search.trim();
      conditions.push({
        OR: [
          { saleNumber: { contains: term, mode: "insensitive" } },
          { user: { name: { contains: term, mode: "insensitive" } } },
          { user: { lastname: { contains: term, mode: "insensitive" } } },
          { customer: { name: { contains: term, mode: "insensitive" } } },
          { customer: { ruc: { contains: term, mode: "insensitive" } } },
        ],
      });
    }

    const where: Prisma.SaleWhereInput =
      conditions.length > 1 ? { AND: conditions } : conditions[0];

    const parsedLimit =
      typeof limit === "number" && Number.isFinite(limit) ? limit : 50;
    const parsedOffset =
      typeof offset === "number" && Number.isFinite(offset) ? offset : 0;
    const safeTake = Math.min(Math.max(parsedLimit, 1), 200);
    const safeSkip = Math.max(parsedOffset, 0);

    const [sales, totalCount] = await prisma.$transaction([
      prisma.sale.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, lastname: true, email: true, role: true } },
          customer: true,
          checkout: true,
        },
        orderBy: { createdAt: "desc" },
        take: safeTake,
        skip: safeSkip,
      }),
      prisma.sale.count({ where }),
    ]);

    return { sales, totalCount };
  }

  async getInvoiceCashiers() {
    const users = await prisma.user.findMany({
      where: {
        deletedAt: null,
        sales: { some: LIVE_SALE },
      },
      select: {
        id: true,
        name: true,
        lastname: true,
      },
      orderBy: [{ name: "asc" }, { lastname: "asc" }],
    });

    return users;
  }

  /**
   * One page of the sales history with its summary (totals per status), in two queries.
   * Only the columns the page shows are selected (no password hashes, no items).
   */
  async getHistoryPage(
    filters: {
      userId?: string;
      statuses?: SaleStatus[];
      dateFrom?: Date;
      dateTo?: Date; // exclusive
      search?: string;
    },
    limit: number,
    offset: number
  ) {
    const where: Prisma.SaleWhereInput = { ...LIVE_SALE };
    if (filters.userId) where.userId = filters.userId;
    if (filters.statuses?.length) where.status = { in: filters.statuses, not: SaleStatus.DRAFT };
    if (filters.dateFrom || filters.dateTo) {
      where.createdAt = {
        ...(filters.dateFrom ? { gte: filters.dateFrom } : {}),
        ...(filters.dateTo ? { lt: filters.dateTo } : {}),
      };
    }
    const term = filters.search?.trim();
    if (term) {
      const contains = { contains: term, mode: "insensitive" as const };
      where.OR = [
        { saleNumber: contains },
        { customer: { name: contains } },
        { customer: { ruc: contains } },
        { user: { name: contains } },
        { user: { lastname: contains } },
      ];
    }

    const [rows, perStatus] = await Promise.all([
      prisma.sale.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: limit,
        skip: offset,
        select: {
          id: true,
          saleNumber: true,
          createdAt: true,
          status: true,
          total: true,
          user: { select: { name: true, lastname: true } },
          customer: { select: { name: true, ruc: true } },
          checkout: { select: { name: true } },
        },
      }),
      prisma.sale.groupBy({
        by: ["status"],
        where,
        _count: { _all: true },
        _sum: { total: true },
      }),
    ]);

    return { rows, perStatus };
  }

  /** Number of the user's most recent invoice (null when they have none). */
  async getLatestSaleNumber(userId: string): Promise<string | null> {
    const sale = await prisma.sale.findFirst({
      where: { ...LIVE_SALE, userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { saleNumber: true },
    });
    return sale?.saleNumber ?? null;
  }

  /**
   * Neighbouring invoices of `current` inside a filtered set, ordered by creation time.
   * previous = the invoice just before (older), next = the one just after (newer).
   */
  async getNeighbors(
    current: { id: string; createdAt: Date },
    filter: { userId?: string; dateFrom?: Date; dateTo?: Date } = {}
  ): Promise<{ previous: string | null; next: string | null }> {
    const base: Prisma.SaleWhereInput = { ...LIVE_SALE };
    if (filter.userId) base.userId = filter.userId;
    if (filter.dateFrom || filter.dateTo) {
      base.createdAt = {
        ...(filter.dateFrom ? { gte: filter.dateFrom } : {}),
        ...(filter.dateTo ? { lt: filter.dateTo } : {}),
      };
    }

    const [previous, next] = await Promise.all([
      prisma.sale.findFirst({
        where: {
          AND: [
            base,
            {
              OR: [
                { createdAt: { lt: current.createdAt } },
                { createdAt: current.createdAt, id: { lt: current.id } },
              ],
            },
          ],
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { saleNumber: true },
      }),
      prisma.sale.findFirst({
        where: {
          AND: [
            base,
            {
              OR: [
                { createdAt: { gt: current.createdAt } },
                { createdAt: current.createdAt, id: { gt: current.id } },
              ],
            },
          ],
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { saleNumber: true },
      }),
    ]);

    return { previous: previous?.saleNumber ?? null, next: next?.saleNumber ?? null };
  }

  /**
   * Lightweight list for the billing "Historial" modal: only the columns it shows
   * (no items, no products, no user/password data).
   */
  async getSalesHistorySummary(userId: string, limit = 50) {
    return await prisma.sale.findMany({
      where: { ...LIVE_SALE, userId },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: HISTORY_SUMMARY_SELECT,
    });
  }

  /** Same shape as getSalesHistorySummary, filtered by invoice number / customer RUC / name. */
  async searchSalesSummary(query: string, limit = 50) {
    const q = query.trim();
    const numericLike = /^[\d-]+$/.test(q);
    // Digits-only queries don't need case-insensitive regex (cheaper on MongoDB).
    const text = numericLike ? { contains: q } : { contains: q, mode: "insensitive" as const };
    return await prisma.sale.findMany({
      where: {
        ...LIVE_SALE,
        OR: [
          { saleNumber: text },
          { customer: { OR: [{ ruc: text }, ...(numericLike ? [] : [{ name: text }])] } },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: HISTORY_SUMMARY_SELECT,
    });
  }

  /**
   * Busca ventas por coincidencia parcial en saleNumber, ruc o nombre del cliente
   */
  async searchSales(query: string, limit = 20) {
    return await prisma.sale.findMany({
      where: {
        ...LIVE_SALE,
        OR: [
          { saleNumber: { contains: query, mode: "insensitive" } },
          {
            customer: {
              OR: [
                { ruc: { contains: query, mode: "insensitive" } },
                { name: { contains: query, mode: "insensitive" } },
              ],
            },
          },
        ],
      },
      include: {
        saleItems: { where: LIVE_ITEMS, include: { product: true } },
        user: { select: { id: true, name: true, lastname: true, email: true, role: true } },
        customer: true,
      },
      take: limit,
      orderBy: { createdAt: "desc" },
    });
  }
}

const HISTORY_SUMMARY_SELECT = {
  id: true,
  saleNumber: true,
  createdAt: true,
  subtotal: true,
  tax: true,
  total: true,
  status: true,
  customer: { select: { name: true, ruc: true } },
} satisfies Prisma.SaleSelect;

export const saleDatasource = new SaleDatasource();
