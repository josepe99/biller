"use client";

import { ReactNode } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { UserListItem } from "@/components/features/admin/users/types";
import { UserTableRow } from "./components/user-table-row";
import { UsersTableSkeleton } from "./components/users-table-skeleton";

interface UsersTableSectionProps {
  /** Shows a skeleton instead of the rows */
  loading?: boolean;
  users: UserListItem[];
  canUpdate: boolean;
  canDelete: boolean;
  /** true when listing inactive (deactivated) users */
  showInactive?: boolean;
  emptyState?: ReactNode;
  onEdit: (user: UserListItem) => void;
  /** Deactivate (soft delete) */
  onDeleteRequest: (user: UserListItem) => void;
  /** Reactivate an inactive user */
  onRestore?: (user: UserListItem) => void;
}

/**
 * Users table. Rendered inside `AdminListPage`, which owns the error message and the
 * permission check; the table grows with its rows (no inner scroll).
 */
export function UsersTableSection({
  loading = false,
  users,
  canUpdate,
  canDelete,
  showInactive = false,
  emptyState,
  onEdit,
  onDeleteRequest,
  onRestore,
}: UsersTableSectionProps) {
  const columns = 4;

  return (
    <>
      {loading ? (
        <UsersTableSkeleton />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nombre</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Rol</TableHead>
              <TableHead className="text-center">
                {showInactive ? "Inactivo desde / Acción" : "Acciones"}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={columns}
                  className="py-8 text-center text-muted-foreground"
                >
                  {emptyState ??
                    (showInactive
                      ? "No hay usuarios inactivos."
                      : "No hay usuarios registrados.")}
                </TableCell>
              </TableRow>
            ) : (
              users.map((user) => (
                <UserTableRow
                  key={user.id}
                  user={user}
                  inactive={showInactive}
                  canUpdate={canUpdate}
                  canDelete={canDelete}
                  onEdit={onEdit}
                  onDeleteRequest={onDeleteRequest}
                  onRestore={onRestore}
                />
              ))
            )}
          </TableBody>
        </Table>
      )}
    </>
  );
}
