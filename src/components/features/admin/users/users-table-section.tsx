"use client";

import { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { getUserRoleLabel } from "@/lib/constants/status-labels";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Edit, RotateCcw, UserX } from "lucide-react";

import { UserListItem } from "@/components/features/admin/users/types";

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

const date = (d?: Date) => (d ? d.toLocaleDateString("es-PY") : "—");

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
    <div className="min-h-[12.5rem] flex-1 overflow-auto rounded-lg border">
      {error && <div className="p-3 text-sm text-red-500">{error}</div>}
      {loading ? (
        <div className="space-y-2 p-3">
          {[...Array(5)].map((_, index) => (
            <div key={index} className="flex items-center gap-4">
              <Skeleton className="h-6 w-1/4" />
              <Skeleton className="h-6 w-1/3" />
              <Skeleton className="h-6 w-1/4" />
              <Skeleton className="h-8 w-16" />
            </div>
          ))}
        </div>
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
                <TableRow key={user.id} className={showInactive ? "text-muted-foreground" : ""}>
                  <TableCell className="font-medium">{user.name}</TableCell>
                  <TableCell>{user.email}</TableCell>
                  <TableCell>
                    <Badge variant={showInactive ? "outline" : "secondary"}>
                      {getUserRoleLabel(user.role)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-center">
                    <div className="flex items-center justify-center gap-1">
                      {showInactive ? (
                        <>
                          <span className="mr-2 text-xs">{date(user.deletedAt)}</span>
                          {canUpdate && onRestore && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8"
                              onClick={() => onRestore(user)}
                            >
                              <RotateCcw className="mr-1 h-4 w-4" /> Reactivar
                            </Button>
                          )}
                        </>
                      ) : (
                        <>
                          {canUpdate && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              aria-label="Editar usuario"
                              onClick={() => onEdit(user)}
                            >
                              <Edit className="h-4 w-4 text-blue-500" />
                            </Button>
                          )}
                          {canDelete && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              aria-label="Desactivar usuario"
                              title="Desactivar usuario"
                              onClick={() => onDeleteRequest(user)}
                            >
                              <UserX className="h-4 w-4 text-red-500" />
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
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
