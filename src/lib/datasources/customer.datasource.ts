import { BaseDatasource } from './base.datasource';
import { buildPage, normalizePagination, type Paginated, type PaginationParams } from '../utils/pagination';

export class CustomerDataSource extends BaseDatasource<'customer'> {
  constructor() {
    super('customer');
  }

  async findByRuc(ruc: string) {
    const exact = await this.model.findFirst({ where: { ruc, deletedAt: null } });
    if (exact || ruc.includes('-')) return exact;
    // RUC typed without check digit ("5534585"): match "5534585-9"
    return await this.model.findFirst({ where: { ruc: { startsWith: `${ruc}-` }, deletedAt: null } });
  }

  /** Lightweight autocomplete: matches RUC or name, small result set, only needed fields. */
  async suggest(query: string, limit = 8) {
    const q = query.trim();
    if (!q) return [];
    return await this.model.findMany({
      where: {
        deletedAt: null,
        OR: [
          { ruc: { contains: q, mode: 'insensitive' } },
          { name: { contains: q, mode: 'insensitive' } },
        ],
      },
      select: { id: true, name: true, ruc: true, phone: true },
      orderBy: { name: 'asc' },
      take: limit,
    });
  }

  /** Paginated list (optionally filtered by name / email / RUC), newest first. */
  async getPage(query: string, params: PaginationParams = {}): Promise<Paginated<any>> {
    const { page, pageSize, skip, take } = normalizePagination(params);
    const q = query.trim();
    const where = q
      ? {
          deletedAt: null,
          OR: [
            { name: { contains: q, mode: 'insensitive' as const } },
            { email: { contains: q, mode: 'insensitive' as const } },
            { ruc: { contains: q, mode: 'insensitive' as const } },
          ],
        }
      : { deletedAt: null };
    const [items, totalCount] = await Promise.all([
      this.model.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip, take }),
      this.model.count({ where }),
    ]);
    return buildPage(items, totalCount, page, pageSize);
  }

  async search(query: string) {
    if (!query) {
      return await this.model.findMany({ where: { deletedAt: null } });
    }
    return await this.model.findMany({
      where: {
        deletedAt: null,
        OR: [
          { name: { contains: query, mode: 'insensitive' } },
          { email: { contains: query, mode: 'insensitive' } },
          { ruc: { contains: query, mode: 'insensitive' } },
        ],
      },
    });
  }

  
}
