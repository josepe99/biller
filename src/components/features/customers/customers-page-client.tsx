"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/hooks/use-toast";

import { getCustomersPage, deleteCustomer } from "@/lib/actions/customerActions";
import { TablePagination } from "@/components/ui/table-pagination";
import { DEFAULT_PAGE_SIZE } from "@/lib/utils/pagination";
import { CustomersHeader } from "@/components/features/customers/customers-header";
import { CustomersSearchBar } from "@/components/features/customers/customers-search-bar";
import { CustomersTable } from "@/components/features/customers/customers-table";
import { CustomerFormDialog } from "@/components/features/customers/customer-form-dialog";
import { CustomerDeleteDialog } from "@/components/features/customers/customer-delete-dialog";
import {
  CustomerListItem,
} from "@/components/features/customers/types";

const PERMISSION_CREATE = "customers:create";
const PERMISSION_READ = "customers:read";
const PERMISSION_UPDATE = "customers:update";
const PERMISSION_DELETE = "customers:delete";
const PERMISSION_MANAGE = "customers:manage";

function mapCustomersResponse(data: unknown): CustomerListItem[] {
  if (!Array.isArray(data)) {
    return [];
  }

  return data.map((customer: any) => ({
    id: String(customer?.id ?? ""),
    name: String(customer?.name ?? ""),
    email: customer?.email ?? null,
    phone: customer?.phone ?? null,
    ruc: customer?.ruc ?? null,
    createdAt:
      customer?.createdAt !== undefined && customer?.createdAt !== null
        ? new Date(customer.createdAt)
        : undefined,
    updatedAt:
      customer?.updatedAt !== undefined && customer?.updatedAt !== null
        ? new Date(customer.updatedAt)
        : undefined,
    deletedAt:
      customer?.deletedAt !== undefined ? customer.deletedAt : undefined,
  }));
}

interface CustomersPageClientProps {
  /** Loaded on the server for the current ?q=&page=&pageSize= (a `Paginated` result) */
  initialPage: unknown;
  initialQuery: string;
  /** Permissions resolved on the server from the session */
  permissions: string[];
}

export function CustomersPageClient({ initialPage, initialQuery, permissions }: CustomersPageClientProps) {
  const router = useRouter();

  const canManage = useMemo(
    () => permissions.includes(PERMISSION_MANAGE),
    [permissions]
  );
  const canCreate = useMemo(
    () => canManage || permissions.includes(PERMISSION_CREATE),
    [canManage, permissions]
  );
  const canUpdate = useMemo(
    () => canManage || permissions.includes(PERMISSION_UPDATE),
    [canManage, permissions]
  );
  const canDelete = useMemo(
    () => canManage || permissions.includes(PERMISSION_DELETE),
    [canManage, permissions]
  );
  const canRead = useMemo(
    () => canManage || permissions.includes(PERMISSION_READ),
    [canManage, permissions]
  );

  const initial = (initialPage ?? {}) as { items?: unknown; totalCount?: number; page?: number; pageSize?: number };
  const [customers, setCustomers] = useState<CustomerListItem[]>(() => mapCustomersResponse(initial.items));
  const [totalCount, setTotalCount] = useState(initial.totalCount ?? 0);
  const [page, setPage] = useState(initial.page ?? 1);
  const [pageSize, setPageSize] = useState(initial.pageSize ?? DEFAULT_PAGE_SIZE);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<"create" | "edit">("create");
  const [selectedCustomer, setSelectedCustomer] =
    useState<CustomerListItem | null>(null);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [customerToDelete, setCustomerToDelete] =
    useState<CustomerListItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const syncUrl = useCallback(
    (query: string, nextPage: number, nextPageSize: number) => {
      const params = new URLSearchParams();
      if (query) params.set("q", query);
      if (nextPage > 1) params.set("page", String(nextPage));
      if (nextPageSize !== DEFAULT_PAGE_SIZE) params.set("pageSize", String(nextPageSize));
      const qs = params.toString();
      window.history.replaceState(window.history.state, "", qs ? `/customers?${qs}` : "/customers");
    },
    []
  );

  const refreshCustomers = useCallback(
    async (query = "", nextPage = 1, nextPageSize = pageSize) => {
      if (!canRead) {
        setCustomers([]);
        setTotalCount(0);
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        let response = await getCustomersPage(query, { page: nextPage, pageSize: nextPageSize });
        // The page may no longer exist (e.g. the last row of the last page was deleted)
        if (response.items.length === 0 && response.totalCount > 0 && nextPage > response.totalPages) {
          nextPage = response.totalPages;
          response = await getCustomersPage(query, { page: nextPage, pageSize: nextPageSize });
        }
        setCustomers(mapCustomersResponse(response.items));
        setTotalCount(response.totalCount);
        setPage(response.page);
        setPageSize(response.pageSize);
        syncUrl(query, response.page, response.pageSize);
        setError(null);
      } catch {
        setError("Error al cargar clientes.");
      } finally {
        setLoading(false);
      }
    },
    [canRead, pageSize, syncUrl]
  );

  const handleBack = () => {
    router.push("/");
  };

  const handleSearch = (query: string) => {
    setSearchQuery(query);
    refreshCustomers(query, 1, pageSize);
  };

  const handleCreateClick = () => {
    if (!canCreate) {
      return;
    }
    setFormMode("create");
    setSelectedCustomer(null);
    setIsFormOpen(true);
  };

  const handleEditCustomer = (customer: CustomerListItem) => {
    if (!canUpdate) {
      return;
    }
    setFormMode("edit");
    setSelectedCustomer(customer);
    setIsFormOpen(true);
  };

  const handleFormSuccess = async () => {
    await refreshCustomers(searchQuery, page, pageSize);
    setIsFormOpen(false);
    setSelectedCustomer(null);
    setFormMode("create");
  };

  const handleFormOpenChange = (open: boolean) => {
    setIsFormOpen(open);
    if (!open) {
      setSelectedCustomer(null);
      setFormMode("create");
    }
  };

  const handleDeleteRequest = (customer: CustomerListItem) => {
    if (!canDelete) {
      return;
    }
    setCustomerToDelete(customer);
    setIsDeleteOpen(true);
  };

  const handleDeleteDialogChange = (open: boolean) => {
    setIsDeleteOpen(open);
    if (!open) {
      setCustomerToDelete(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!customerToDelete) {
      return;
    }

    if (!canDelete) {
      setError("No tienes permisos para eliminar clientes.");
      return;
    }

    setIsDeleting(true);
    try {
      await deleteCustomer(customerToDelete.id);
      await refreshCustomers(searchQuery, page, pageSize);
      handleDeleteDialogChange(false);
      toast({ title: "Cliente eliminado", description: customerToDelete.name });
    } catch {
      setError("Error al eliminar el cliente.");
      toast({ variant: "destructive", title: "No se pudo eliminar el cliente" });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <div className="mx-auto p-3 sm:p-6">
        <CustomersHeader
          canCreate={canCreate}
          onBack={handleBack}
          onCreateClick={handleCreateClick}
        />
        <CustomersSearchBar
          initialQuery={initialQuery}
          onSearch={handleSearch}
          disabled={!canRead}
        />
        <CustomersTable
          customers={customers}
          loading={loading}
          error={error}
          canRead={canRead}
          canUpdate={canUpdate}
          canDelete={canDelete}
          onEdit={handleEditCustomer}
          onDelete={handleDeleteRequest}
        />
        {canRead && (
          <TablePagination
            page={page}
            pageSize={pageSize}
            totalCount={totalCount}
            disabled={loading}
            noun="cliente"
            onPageChange={(next) => refreshCustomers(searchQuery, next, pageSize)}
            onPageSizeChange={(size) => refreshCustomers(searchQuery, 1, size)}
          />
        )}
      </div>
      <CustomerFormDialog
        open={isFormOpen}
        onOpenChange={handleFormOpenChange}
        mode={formMode}
        customer={selectedCustomer}
        onSuccess={handleFormSuccess}
      />
      <CustomerDeleteDialog
        open={isDeleteOpen}
        onOpenChange={handleDeleteDialogChange}
        customer={customerToDelete}
        onConfirm={handleConfirmDelete}
        isDeleting={isDeleting}
      />
    </>
  );
}
