"use client";

import {
  UserFormDialog,
  UserFormValues,
} from "@/components/features/admin/users/user-form-dialog";
import {
  RoleOption,
  UserListItem,
} from "@/components/features/admin/users/types";
import { mapRolesResponse, mapUsersResponse } from "@/components/features/admin/users/user-mappers";
import {
  createUserAction,
  restoreUserAction,
  softDeleteUserAction,
  updateUserAction,
} from "@/lib/actions/userActions";
import { UsersTableSection } from "@/components/features/admin/users/users-table-section";
import { UserDeleteDialog } from "@/components/features/admin/users/user-delete-dialog";
import { ExtraUserDialog } from "@/components/features/admin/users/extra-user-dialog";
import { UsersHeaderAction } from "@/components/features/admin/users/users-header";
import { AdminListPage } from "@/components/features/admin/shared/admin-list-page";
import { AdminFilterTabs } from "@/components/features/admin/shared/components/admin-filter-tabs";
import type { Paginated } from "@/lib/utils/pagination";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/hooks/use-toast";
import { UserRole } from "@prisma/client";

const PERMISSION_CREATE = "users:create";
const PERMISSION_UPDATE = "users:update";
const PERMISSION_DELETE = "users:delete";
const PERMISSION_READ = "users:read";
const PERMISSION_MANAGE = "users:manage";

export type UsersStatus = "active" | "inactive";

interface UsersPageClientProps {
  /** Current page loaded on the server from the URL (password hashes already stripped) */
  users: Paginated<unknown> & { counts: { active: number; inactive: number } };
  /** `?status=` filter: active (default) or inactive (deactivated) users */
  status: UsersStatus;
  /** `?search=` value (name or email) */
  search: string;
  initialRoles: unknown;
  /** Permissions resolved on the server from the session */
  permissions: string[];
}

export function UsersPageClient({ users, status, search, initialRoles, permissions }: UsersPageClientProps) {
  const router = useRouter();

  const canManage = permissions.includes(PERMISSION_MANAGE);
  const canCreate =
    canManage || permissions.includes(PERMISSION_CREATE);
  const canUpdate =
    canManage || permissions.includes(PERMISSION_UPDATE);
  const canDelete =
    canManage || permissions.includes(PERMISSION_DELETE);
  const canRead = canManage || permissions.includes(PERMISSION_READ);

  // The server owns the list (URL pagination, search and status); rows are revived here
  const list = useMemo<Paginated<UserListItem>>(
    () => ({ ...users, items: mapUsersResponse(users.items) }),
    [users],
  );
  const showInactive = status === "inactive";
  const [roles] = useState<RoleOption[]>(() => mapRolesResponse(initialRoles));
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
  // A create or reactivate waiting for the user to accept the extra charge
  const [extraCharge, setExtraCharge] = useState<{ message: string; retry: () => Promise<void> } | null>(null);
  const [isAccepting, setIsAccepting] = useState(false);

  /** Runs a seat-taking action; asks for confirmation when it would cost extra. True when saved. */
  const takeSeat = async (
    run: (acceptExtraCharge: boolean) => Promise<{ success: boolean; error?: string; code?: string }>,
    failureTitle: string,
    onSaved: () => void,
    acceptExtraCharge = false,
  ): Promise<void> => {
    const result = await run(acceptExtraCharge);
    if (result.success) return onSaved();
    if (result.code === "EXTRA_USER_CONFIRMATION_REQUIRED" && result.error) {
      handleModalChange(false);
      setExtraCharge({ message: result.error, retry: () => takeSeat(run, failureTitle, onSaved, true) });
      return;
    }
    setError(result.error ?? failureTitle);
    toast({ variant: "destructive", title: failureTitle, description: result.error });
  };

  const handleAcceptCharge = async () => {
    if (!extraCharge) return;
    setIsAccepting(true);
    try {
      await extraCharge.retry();
    } catch {
      toast({ variant: "destructive", title: "No se pudo guardar el usuario" });
    } finally {
      setExtraCharge(null);
      setIsAccepting(false);
    }
  };

  // Re-render the server page so the current page, counts and filters stay in sync
  const refreshUsers = () => {
    router.refresh();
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

        const updated = await updateUserAction(editingUser.id, {
          name,
          role: role as UserRole,
        });
        if (!updated) throw new Error("update rejected");
        refreshUsers();
        handleModalChange(false);
        toast({ title: "Usuario actualizado", description: name });
      } else {
        if (!canCreate) {
          setError("No tienes permisos para crear usuarios.");
          return;
        }

        if (!email || !password) {
          setError("Email y contraseña son obligatorios para crear usuarios.");
          return;
        }

        await takeSeat(
          (acceptExtraCharge) =>
            createUserAction({ name, email, password, role: role as UserRole }, { acceptExtraCharge }),
          "No se pudo guardar el usuario",
          () => {
            refreshUsers();
            handleModalChange(false);
            toast({ title: "Usuario creado", description: name });
          },
        );
      }
    } catch {
      setError("Error al guardar el usuario.");
      toast({ variant: "destructive", title: "No se pudo guardar el usuario" });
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
      await takeSeat(
        (acceptExtraCharge) => restoreUserAction(user.id, { acceptExtraCharge }),
        "No se pudo reactivar el usuario",
        () => {
          refreshUsers();
          toast({ title: "Usuario reactivado", description: user.name });
        },
      );
    } catch {
      setError("Error al reactivar el usuario.");
      toast({ variant: "destructive", title: "No se pudo reactivar el usuario" });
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
      refreshUsers();
      handleDeleteDialogChange(false);
      toast({ title: "Usuario desactivado", description: userToDelete.name });
    } catch {
      setError("Error al eliminar el usuario.");
      toast({ variant: "destructive", title: "No se pudo desactivar el usuario" });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <AdminListPage
        backwardHref="/admin"
        header={{ title: "Usuarios" }}
        action={<UsersHeaderAction canCreate={canCreate} onCreateClick={handleCreateClick} />}
        filters={
          <AdminFilterTabs
            param="status"
            value={status}
            ariaLabel="Estado de usuarios"
            options={[
              { value: "active", label: "Activos", count: users.counts.active },
              { value: "inactive", label: "Inactivos", count: users.counts.inactive },
            ]}
          />
        }
        search={{ value: search, placeholder: "Buscar por nombre o email" }}
        list={list}
        noun="usuario"
        canRead={canRead}
        error={error}
      >
        <UsersTableSection
          users={list.items}
          showInactive={showInactive}
          canUpdate={canUpdate}
          canDelete={canDelete}
          emptyState={search ? "Ningún usuario coincide con la búsqueda." : undefined}
          onEdit={handleEditUser}
          onDeleteRequest={handleDeleteRequest}
          onRestore={handleRestore}
        />
      </AdminListPage>
      <UserFormDialog
        open={isUserModalOpen}
        onOpenChange={handleModalChange}
        roles={roles}
        editingUser={editingUser}
        onSubmit={handleSubmitUser}
      />
      <ExtraUserDialog
        message={extraCharge?.message ?? null}
        isSaving={isAccepting}
        onCancel={() => setExtraCharge(null)}
        onConfirm={handleAcceptCharge}
      />
      <UserDeleteDialog
        open={isDeleteDialogOpen}
        onOpenChange={handleDeleteDialogChange}
        user={userToDelete}
        onConfirm={handleConfirmDelete}
        isDeleting={isDeleting}
      />
    </>
  );
}
