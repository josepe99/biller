"use server"

import { can, requireAccess } from '@/lib/utils/guard'
import { CashRegisterController } from '@/lib/controllers/cashRegister.controller';
import { assertRegisterOwnedByCloud } from '@/lib/sync/ownership';
import type { CashRegisterPageParams } from '@/lib/datasources/cashRegister.datasource';
import { getServerPermissions } from '@/lib/utils/server-auth';
import { buildPage, normalizePagination } from '@/lib/utils/pagination';

const controller = new CashRegisterController();

export async function getAllCashRegisters() {
  await requireAccess('cashRegister:read')
	return await controller.getAll();
}

/** Paginated open/close history (optional status / name filter): `{ items, totalCount, page, pageSize, totalPages }`. */
export async function getCashRegistersPage(params: CashRegisterPageParams = {}) {
	// Permissions come from the session cookie: without read access the list is empty
	const perms = await getServerPermissions();
	if (!perms.includes('cashRegister:read') && !perms.includes('cashRegister:manage')) {
		const { page, pageSize } = normalizePagination(params);
		return buildPage([], 0, page, pageSize);
	}
	return await controller.getPage({
		page: params.page,
		pageSize: params.pageSize,
		search: params.search,
		status: params.status === 'OPEN' || params.status === 'CLOSED' ? params.status : undefined,
	});
}

export async function getCashRegisterById(id: string) {
  await requireAccess('cashRegister:read')
	return await controller.getById(id);
}

export async function openCheckout(params: {
	checkoutId: string;
	openedById: string;
	initialCash: number;
	openingNotes?: string;
	openedAt?: Date;
}) {
  const actor = await requireAccess('cashRegister:create')
  params = { ...params, openedById: actor.id }
	return await controller.openCheckout(params);
}

export async function closeCheckout(params: {
	id: string;
	closedById: string;
	finalAmounts: Record<string, number>;
	closingNotes?: string;
	closedAt?: Date;
	totalSales?: number;
	totalCash?: number;
	totalCard?: number;
	totalOther?: number;
	// expectedMoney and missingMoney are computed server-side in the controller
}) {
  const actor = await requireAccess('cashRegister:create', 'cashRegister:update')
  params = { ...params, closedById: actor.id }
	// The register of a checkout run by a local edge server is closed there (its own sync command closes it here)
	await assertRegisterOwnedByCloud(params.id);
	return await controller.closeCheckout(params);
}

export async function getActiveCashRegisterByUser(userId: string) {
  const actor = await requireAccess()
  if (!can(actor.permissions, 'cashRegister:update')) userId = actor.id
	return controller.getActiveByUser(userId);
}

export async function getCashRegistersByUser(userId: string) {
  const actor = await requireAccess()
  if (!can(actor.permissions, 'cashRegister:update')) userId = actor.id
	return controller.getByUser(userId);
}

export async function updateCashRegister(id: string, data: any) {
  await requireAccess('cashRegister:update')
  // Only the notes are editable from the UI; amounts, owner and status are never taken from the client
  data = { openingNotes: data?.openingNotes, closingNotes: data?.closingNotes }
	return controller.update(id, data);
}

export async function deleteCashRegister(id: string) {
  await requireAccess('cashRegister:delete')
	return controller.delete(id);
}
