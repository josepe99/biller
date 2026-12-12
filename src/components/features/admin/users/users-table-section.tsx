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
  loading: boolean;
  error: string | null;
  users: UserListItem[];
  canRead: boolean;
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

export function UsersTableSection({
  loading,
  error,
  users,
  canRead,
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
    <div className="rounded-lg border">
      {error && <div className="p-3 text-sm text-red-500">{error}</div>}
      {loading ? (
        <UsersTableSkeleton />
      ) : canRead ? (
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
      ) : (
        <div className="p-3 text-sm text-muted-foreground">
          No tienes permiso para ver los usuarios.
        </div>
      )}
    </div>
  );
}
