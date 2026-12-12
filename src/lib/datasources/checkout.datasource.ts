import { Checkout, CheckoutSummary, CheckoutWithSales } from '@/lib/types';
import { BaseDatasource } from '@/lib/datasources/base.datasource';
import { prisma } from '@/lib/prisma';
import { LIVE_ITEMS, LIVE_SALE } from '@/lib/constants/sale-filters';
import { Prisma } from '@prisma/client';
import { buildPage, normalizePagination, type PaginationParams } from '@/lib/utils/pagination';

export interface CheckoutPageParams extends PaginationParams {
  /** Partial, case-insensitive match on name or description */
  search?: string;
}

export class CheckoutDatasource extends BaseDatasource<'checkout'> {
  constructor() {
    super('checkout');
  }

  getList() {
    return prisma.checkout.findMany({
      where: {
        deletedAt: null,
      },
      orderBy: {
        name: 'asc',
      },
    });
  }

  /** One page of live checkouts (principal first, then by name) for the admin list. */
  async getPage(params: CheckoutPageParams = {}) {
    const { page, pageSize, skip, take } = normalizePagination(params);
    const search = params.search?.trim();
    const where: Prisma.CheckoutWhereInput = {
      deletedAt: null,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, totalCount] = await Promise.all([
      prisma.checkout.findMany({
        where,
        select: { id: true, name: true, description: true, isPrincipal: true },
        orderBy: [{ isPrincipal: 'desc' }, { name: 'asc' }, { id: 'asc' }],
        skip,
        take,
      }),
      prisma.checkout.count({ where }),
    ]);
    return buildPage(items, totalCount, page, pageSize);
  }

  async getAllCheckouts(): Promise<CheckoutSummary[]> {
    const checkouts = await prisma.checkout.findMany({
      where: {
        deletedAt: null,
      },
      include: {
        sales: {
          where: LIVE_SALE,
          include: {
            user: {
              select: {
                name: true,
                lastname: true,
              },
            },
          },
        },
        cashRegisters: {
          include: {
            openedBy: {
              select: {
                name: true,
                lastname: true,
              },
            },
            closedBy: {
              select: {
                name: true,
                lastname: true,
              },
            },
          },
        },
      },
      orderBy: {
        name: 'asc',
      },
    });

    return checkouts.map(checkout => ({
      id: checkout.id,
      name: checkout.name,
      description: checkout.description,
  isPrincipal: checkout.isPrincipal ?? false,
      createdAt: checkout.createdAt,
      updatedAt: checkout.updatedAt,
      salesCount: checkout.sales.length,
      cashRegistersCount: checkout.cashRegisters.length,
    }));
  }

  async getCheckoutById(id: string): Promise<CheckoutWithSales | null> {
    const checkout = await prisma.checkout.findUnique({
      where: { 
        id,
        deletedAt: null,
      },
      include: {
        sales: {
          where: LIVE_SALE,
          include: {
            user: {
              select: {
                name: true,
                lastname: true,
              },
            },
          },
        },
        cashRegisters: {
          include: {
            openedBy: {
              select: {
                name: true,
                lastname: true,
              },
            },
            closedBy: {
              select: {
                name: true,
                lastname: true,
              },
            },
          },
        },
      },
    });

    if (!checkout) return null;

    return checkout;
  }

  async updateCheckout(id: string, data: any) {
    const checkout = await prisma.checkout.update({
      where: { id },
      data: {
        name: data.name,
        description: data.description,
        updatedAt: new Date(),
      },
      include: {
        sales: { where: LIVE_SALE },
        cashRegisters: true,
      },
    });

    return {
      id: checkout.id,
      name: checkout.name,
      description: checkout.description,
      createdAt: checkout.createdAt,
      updatedAt: checkout.updatedAt,
      salesCount: checkout.sales.length,
      cashRegistersCount: checkout.cashRegisters.length,
    };
  }

  async getActiveCheckouts() {
    const checkouts = await prisma.checkout.findMany({
      where: {
        deletedAt: null,
      },
      orderBy: {
        name: 'asc',
      },
    });

    return checkouts.map(checkout => ({
      id: checkout.id,
      name: checkout.name,
      description: checkout.description,
      createdAt: checkout.createdAt,
      updatedAt: checkout.updatedAt,
    }));
  }

  async getCheckoutWithSales(id: string) {
    const checkout = await prisma.checkout.findUnique({
      where: {
        id,
        deletedAt: null,
      },
      include: {
        sales: {
          where: LIVE_SALE,
          include: {
            user: {
              select: {
                name: true,
                lastname: true,
              },
            },
            customer: {
              select: {
                name: true,
                email: true,
              },
            },
            saleItems: {
              where: LIVE_ITEMS,
              include: {
                product: {
                  select: {
                    name: true,
                    price: true,
                  },
                },
              },
            },
          },
          orderBy: {
            createdAt: 'desc',
          },
        },
      },
    });

    if (!checkout) return null;

    return {
      id: checkout.id,
      name: checkout.name,
      description: checkout.description,
      createdAt: checkout.createdAt,
      updatedAt: checkout.updatedAt,
      sales: checkout.sales,
    };
  }
}
