import { BaseDatasource } from './base.datasource';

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
