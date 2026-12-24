"use server";

import { requireAccess } from '@/lib/utils/guard'
import { CheckoutController } from "@/lib/controllers/checkout.controller";
import type { CheckoutPageParams } from "@/lib/datasources/checkout.datasource";
import { getServerPermissions } from "@/lib/utils/server-auth";
import { buildPage, normalizePagination } from "@/lib/utils/pagination";
import { canListCheckouts } from "@/lib/constants/checkout-permissions";

const checkoutController = new CheckoutController();

// Crear un nuevo checkout
export async function createCheckout(data: any) {
  await requireAccess('checkout:update')
  // Asume que el checkoutController tiene un método create heredado de BaseController
  return await checkoutController.create(data);
}

// Obtener un checkout por ID
export async function getCheckoutById(id: string) {
  await requireAccess('checkout:read')
  return await checkoutController.getCheckoutById(id);
}

// Listar todos los checkouts
export async function getAllCheckouts() {
  await requireAccess('checkout:read')
  return await checkoutController.getAllCheckouts();
}

// Actualizar un checkout
export async function updateCheckout(id: string, data: any) {
  await requireAccess('checkout:update')
  // Asume que el checkoutController tiene un método update heredado de BaseController
  return await checkoutController.update(id, data);
}

// Eliminar un checkout (soft delete)
export async function deleteCheckout(id: string) {
  await requireAccess('checkout:delete')
  // Asume que el checkoutController tiene un método delete heredado de BaseController
  return await checkoutController.delete(id);
}

export async function getCheckoutList() {
  await requireAccess('checkout:read')
  return await checkoutController.getList();
}

/** One page of checkouts for the admin list. Permissions come from the session cookie. */
export async function getCheckoutsPageAction(params: CheckoutPageParams = {}) {
  const perms = await getServerPermissions();
  if (!canListCheckouts(perms)) {
    const { page, pageSize } = normalizePagination(params);
    return buildPage([], 0, page, pageSize);
  }
  return await checkoutController.getPage({ page: params.page, pageSize: params.pageSize, search: params.search });
}
