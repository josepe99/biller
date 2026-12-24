"use server"

import { requireAccess } from '@/lib/utils/guard'
import { customerController } from '../controllers/customer.controller';

export async function getAllCustomers() {
  await requireAccess('customers:read')
  return await customerController.getAll();
}

/** Paginated customers: `{ items, totalCount, page, pageSize, totalPages }`. */
export async function getCustomersPage(query = "", params: { page?: number; pageSize?: number } = {}) {
  await requireAccess('customers:read')
  return await customerController.getPage(query, params);
}

export async function getCustomerById(id: string) {
  await requireAccess('customers:read')
  return await customerController.getById(id);
}

export async function createCustomer(data: any) {
  await requireAccess('customers:create', 'sales:create')
  return await customerController.create(data);
}

export async function updateCustomer(id: string, data: any) {
  await requireAccess('customers:update')
  return await customerController.update(id, data);
}

export async function deleteCustomer(id: string) {
  await requireAccess('customers:delete')
  return await customerController.delete(id);
}

export async function findCustomerByRuc(ruc: string) {
  await requireAccess('customers:read', 'sales:create')
  return await customerController.findByRuc(ruc);
}

export async function suggestCustomersAction(query: string) {
  await requireAccess('customers:read', 'sales:create')
  try {
    return await customerController.suggest(query, 8);
  } catch (error) {
    console.error('Error suggesting customers:', error);
    return [];
  }
}

export async function searchCustomers(query: string) {
  await requireAccess('customers:read', 'sales:create')
  return await customerController.search(query);
}
