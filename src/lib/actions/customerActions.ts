"use server"

import { customerController } from '../controllers/customer.controller';

export async function getAllCustomers() {
  return await customerController.getAll();
}

/** Paginated customers: `{ items, totalCount, page, pageSize, totalPages }`. */
export async function getCustomersPage(query = "", params: { page?: number; pageSize?: number } = {}) {
  return await customerController.getPage(query, params);
}

export async function getCustomerById(id: string) {
  return await customerController.getById(id);
}

export async function createCustomer(data: any) {
  return await customerController.create(data);
}

export async function updateCustomer(id: string, data: any) {
  return await customerController.update(id, data);
}

export async function deleteCustomer(id: string) {
  return await customerController.delete(id);
}

export async function findCustomerByRuc(ruc: string) {
  return await customerController.findByRuc(ruc);
}

export async function suggestCustomersAction(query: string) {
  try {
    return await customerController.suggest(query, 8);
  } catch (error) {
    console.error('Error suggesting customers:', error);
    return [];
  }
}

export async function searchCustomers(query: string) {
  return await customerController.search(query);
}
