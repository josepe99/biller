import { BaseController } from './base.controller';
import { CustomerDataSource } from '../datasources/customer.datasource';

export class CustomerController extends BaseController<CustomerDataSource> {
  constructor(datasource: CustomerDataSource) {
    super(datasource);
  }

  async findByRuc(ruc: string) {
    return await this.datasource.findByRuc(ruc);
  }

  async suggest(query: string, limit?: number) {
    return await this.datasource.suggest(query, limit);
  }

  async getPage(query: string, params?: { page?: number; pageSize?: number }) {
    return await this.datasource.getPage(query, params);
  }

  async search(query: string) {
    return await this.datasource.search(query);
  }
}


export const customerController = new CustomerController(new CustomerDataSource());