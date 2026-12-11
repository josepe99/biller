"use client";

import {
  UserFormDialog,
  UserFormValues,
} from "@/components/features/admin/users/user-form-dialog";
import {
  RoleOption,
  UserListItem,
} from "@/components/features/admin/users/types";
import {
  createUserAction,
  getAllUsersAction,
  restoreUserAction,
  softDeleteUserAction,
  updateUserAction,
} from "@/lib/actions/userActions";
import { UsersTableSection } from "@/components/features/admin/users/users-table-section";
import { UserDeleteDialog } from "@/components/features/admin/users/user-delete-dialog";
import { UsersHeader } from "@/components/features/admin/users/users-header";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { UserRole } from "@prisma/client";
import { TablePagination, useClientPagination } from "@/components/ui/table-pagination";


const PERMISSION_CREATE = "users:create";
const PERMISSION_UPDATE = "users:update";
const PERMISSION_DELETE = "users:delete";
const PERMISSION_READ = "users:read";
const PERMISSION_MANAGE = "users:manage";

function mapUsersResponse(response: unknown): UserListItem[] {
  if (!Array.isArray(response)) {
    return [];
  }

  return response.map((user: any) => ({
    id: String(user.id ?? ""),
    name: String(user.name ?? ""),
    email: String(user.email ?? ""),
    role: user.role ?? "",
    loginAttempts: user.loginAttempts ?? undefined,
    lockedUntil:
      user.lockedUntil === null || user.lockedUntil === undefined
        ? undefined
        : new Date(user.lockedUntil),
    lastLoginAt:
      user.lastLoginAt === null || user.lastLoginAt === undefined
        ? undefined
        : new Date(user.lastLoginAt),
    createdAt:
      user.createdAt === null || user.createdAt === undefined
        ? undefined
        : new Date(user.createdAt),
    updatedAt:
      user.updatedAt === null || user.updatedAt === undefined
        ? undefined
        : new Date(user.updatedAt),
    deletedAt:
      user.deletedAt === null || user.deletedAt === undefined
        ? undefined
        : new Date(user.deletedAt),
  }));
}

function mapRolesResponse(response: unknown): RoleOption[] {
  if (!Array.isArray(response)) {
    return [];
  }

  return response
    .filter((role: any) => role?.id && role?.name)
    .map((role: any) => ({
      id: String(role.id),
      name: String(role.name),
    }));
}

interface UsersPageClientProps {
  /** Loaded on the server (includes inactive users; password hashes already stripped) */
  initialUsers: unknown;
  initialRoles: unknown;
  /** Permissions resolved on the server from the session */
  permissions: string[];
}

export function UsersPageClient({ initialUsers, initialRoles, permissions }: UsersPageClientProps) {
  const router = useRouter();

  const canManage = permissions.includes(PERMISSION_MANAGE);
  const canCreate =
    canManage || permissions.includes(PERMISSION_CREATE);
  const canUpdate =
    canManage || permissions.includes(PERMISSION_UPDATE);
  const canDelete =
    canManage || permissions.includes(PERMISSION_DELETE);
  const canRead = canManage || permissions.includes(PERMISSION_READ);

  const [users, setUsers] = useState<UserListItem[]>(() => mapUsersResponse(initialUsers));
  // Primary view = active users; inactive (deactivated) users live in their own tab.
  const [view, setView] = useState<"active" | "inactive">("active");
  const activeUsers = useMemo(() => users.filter((u) => !u.deletedAt), [users]);
  const inactiveUsers = useMemo(() => users.filter((u) => !!u.deletedAt), [users]);
  const visibleUsers = view === "active" || inactiveUsers.length === 0 ? activeUsers : inactiveUsers;
  const { pageItems: pagedUsers, paginationProps } = useClientPagination(visibleUsers, { resetKey: view });
  const [roles] = useState<RoleOption[]>(() => mapRolesResponse(initialRoles));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserListItem | null>(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const handleDeleteDialogChange = (open: boolean) => {
    setIsDeleteDialogOpen(open);
    if (!open) {
      setUserToDelete(null);
    }
  };
  const [userToDelete, setUserToDelete] = useState<UserListItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const refreshUsers = async () => {
    setLoading(true);
    try {
      const usersResponse = await getAllUsersAction({ includeDeleted: true });
      setUsers(mapUsersResponse(usersResponse));
    } catch {
      setError("Error al cargar usuarios.");
    } finally {
      setLoading(false);
    }
  };

  const handleBack = () => {
    router.push("/admin");
  };

  const handleModalChange = (open: boolean) => {
    setIsUserModalOpen(open);
    if (!open) {
      setEditingUser(null);
    }
  };

  const handleCreateClick = () => {
    setEditingUser(null);
    setIsUserModalOpen(true);
  };

  const handleEditUser = (user: UserListItem) => {
    setEditingUser(user);
    setIsUserModalOpen(true);
  };

  const handleSubmitUser = async ({
    name,
    role,
    email,
    password,
  }: UserFormValues) => {
    setError(null);
    try {
      if (editingUser) {
        if (!canUpdate) {
          setError("No tienes permisos para actualizar usuarios.");
          return;
        }

        await updateUserAction(editingUser.id, {
          name,
          role: role as UserRole,
        });
      } else {
        if (!canCreate) {
          setError("No tienes permisos para crear usuarios.");
          return;
        }

        if (!email || !password) {
          setError("Email y contraseña son obligatorios para crear usuarios.");
          return;
        }

        await createUserAction({
          name,
          email,
          password,
          role: role as UserRole,
        });
      }

      await refreshUsers();
      handleModalChange(false);
    } catch {
      setError("Error al guardar el usuario.");
    }
  };

  const handleDeleteRequest = (user: UserListItem) => {
    setUserToDelete(user);
    setIsDeleteDialogOpen(true);
  };

  const handleRestore = async (user: UserListItem) => {
    if (!canUpdate) {
      setError("No tienes permisos para reactivar usuarios.");
      return;
    }
    try {
      await restoreUserAction(user.id);
      await refreshUsers();
    } catch {
      setError("Error al reactivar el usuario.");
    }
  };

  const handleConfirmDelete = async () => {
    if (!userToDelete) {
      return;
    }

    if (!canDelete) {
      setError("No tienes permisos para eliminar usuarios.");
      return;
    }

    setIsDeleting(true);
    try {
      await softDeleteUserAction(userToDelete.id);
      await refreshUsers();
      handleDeleteDialogChange(false);
    } catch {
      setError("Error al eliminar el usuario.");
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <UsersHeader
        canCreate={canCreate}
        onBack={handleBack}
        onCreateClick={handleCreateClick}
      />

      {/* Active is the main view; inactive users are one click away, visually secondary. */}
      <div className="mb-2 flex items-center gap-1 text-sm" role="tablist" aria-label="Estado de usuarios">
        <button
          role="tab"
          aria-selected={view === "active"}
          onClick={() => setView("active")}
          className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
            view === "active"
              ? "bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300"
              : "text-muted-foreground hover:bg-muted"
          }`}
        >
          Activos <span className="ml-1 text-xs opacity-70">{activeUsers.length}</span>
        </button>
        {inactiveUsers.length > 0 && (
          <button
            role="tab"
            aria-selected={view === "inactive"}
            onClick={() => setView("inactive")}
            className={`rounded-md px-3 py-1.5 text-xs transition-colors ${
              view === "inactive"
                ? "bg-muted font-medium text-foreground"
                : "text-muted-foreground hover:bg-muted"
            }`}
          >
            Inactivos <span className="ml-1 opacity-70">{inactiveUsers.length}</span>
          </button>
        )}
      </div>

      <UsersTableSection
        loading={loading}
        error={error}
        users={pagedUsers}
        showInactive={view === "inactive" && inactiveUsers.length > 0}
        canRead={canRead}
        canUpdate={canUpdate}
        canDelete={canDelete}
        onEdit={handleEditUser}
        onDeleteRequest={handleDeleteRequest}
        onRestore={handleRestore}
      />
      {canRead && !loading && visibleUsers.length > 0 && (
        <TablePagination {...paginationProps} noun="usuario" />
      )}
      <UserFormDialog
        open={isUserModalOpen}
        onOpenChange={handleModalChange}
        roles={roles}
        editingUser={editingUser}
        onSubmit={handleSubmitUser}
      />
      <UserDeleteDialog
        open={isDeleteDialogOpen}
        onOpenChange={handleDeleteDialogChange}
        user={userToDelete}
        onConfirm={handleConfirmDelete}
        isDeleting={isDeleting}
      />
    </div>
  );
}
